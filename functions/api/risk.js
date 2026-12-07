import { json } from '../_lib/intel.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { clientScope } from '../_lib/clientaccess.js';
import { RISKS, RISK_LABELS, clampConf } from '../_lib/risk.js';

const PAGE = 50;
const MAX_DAYS = 90;
const csvCell = (v) => { const s = String(v ?? '').replace(/\s+/g, ' '); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };

// GET   /api/risk?days=30&kind=all|news|social|whatsapp&label=&clientId=&before=<unix>&format=csv
//       -> threshold, counts per label and source, and the flagged items (newest first, one page). Flags are advisory:
//          they mark text for a person to read. Nothing is hidden, removed or reported because of them.
//          News and social are shared public sources, so they are not tied to one client; WhatsApp is private to the organisation.
// PATCH /api/risk { minConf }  -> owner only: the lowest confidence (1-100) at which a flag is shown. Audited.
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id, minConf = data.auth.org.riskMinConf ?? 60;
    const q = new URL(request.url).searchParams;
    const days = Math.min(Math.max(parseInt(q.get('days') || '30', 10) || 30, 1), MAX_DAYS);
    const kind = ['news', 'social', 'whatsapp'].includes(q.get('kind')) ? q.get('kind') : 'all';
    const label = RISKS.includes(q.get('label')) && q.get('label') !== 'none' ? q.get('label') : null;
    const clientId = q.get('clientId') || null;
    const before = parseInt(q.get('before') || '', 10);
    const csv = q.get('format') === 'csv';
    const since = Math.floor(Date.now() / 1000) - days * 86400;
    const limit = csv ? 500 : PAGE;

    const sources = {
        news: { table: 'items', time: 'published_at', text: 'title', extra: 'url, source', where: [], args: [] },
        social: { table: 'social_posts', time: 'published_at', text: 'text', extra: 'url, label AS source', where: [], args: [] },
        whatsapp: { table: 'wa_messages', time: 'published_at', text: 'text', extra: 'NULL AS url, direction AS source', where: ['org_id = ?'], args: [orgId] },
        facebook: { table: 'fb_mentions', time: 'published_at', text: 'text', extra: "url, 'Facebook' AS source", where: ['org_id = ?', "platform = 'facebook'"], args: [orgId] },
        threads: { table: 'fb_mentions', time: 'published_at', text: 'text', extra: "url, 'Threads' AS source", where: ['org_id = ?', "platform = 'threads'"], args: [orgId] },
    };
    if (clientId) { sources.threads.where.push('client_id = ?'); sources.threads.args.push(clientId); }
    if (clientId) { sources.facebook.where.push('client_id = ?'); sources.facebook.args.push(clientId); }
    const fbScope = clientScope(data.auth, 'client_id');
    sources.facebook.where.push(fbScope.clause); sources.facebook.args.push(...fbScope.args);
    sources.threads.where.push(fbScope.clause); sources.threads.args.push(...fbScope.args);
    if (clientId) { sources.whatsapp.where.push('client_id = ?'); sources.whatsapp.args.push(clientId); }
    const waScope = clientScope(data.auth, 'client_id'); // never count or list WhatsApp messages of a client this person may not see
    sources.whatsapp.where.push(waScope.clause); sources.whatsapp.args.push(...waScope.args);
    const active = kind === 'all' ? Object.keys(sources) : [kind];

    const counts = {}, items = [];
    for (const k of active) {
        const s = sources[k];
        const base = [`${s.time} >= ?`, "risk IS NOT NULL AND risk != 'none' AND risk_conf >= ?", ...s.where];
        const baseArgs = [since, minConf, ...s.args];
        const { results: groups } = await env.DB.prepare(`SELECT risk, COUNT(*) AS n FROM ${s.table} WHERE ${base.join(' AND ')} GROUP BY risk`).bind(...baseArgs).all();
        counts[k] = Object.fromEntries(groups.map((g) => [g.risk, g.n]));
        const where = [...base], args = [...baseArgs];
        if (label) { where.push('risk = ?'); args.push(label); }
        if (Number.isFinite(before)) { where.push(`${s.time} < ?`); args.push(before); }
        const { results } = await env.DB.prepare(
            `SELECT id, ${s.text} AS text, ${s.extra}, ${s.time} AS publishedAt, risk, risk_conf AS riskConf FROM ${s.table} WHERE ${where.join(' AND ')} ORDER BY ${s.time} DESC LIMIT ?`,
        ).bind(...args, limit).all();
        for (const r of results) items.push({ kind: k, ...r });
    }
    items.sort((a, b) => b.publishedAt - a.publishedAt);
    const page = items.slice(0, limit);

    if (csv) {
        await auditAs(env, data, request, 'risk.export', null, `${page.length} flagged items, last ${days} days`); // a download of flagged text is recorded
        const lines = ['Source,Flag,Confidence %,Date,Text,Link'];
        for (const r of page) lines.push([r.kind, RISK_LABELS[r.risk] || r.risk, r.riskConf, new Date(r.publishedAt * 1000).toISOString().slice(0, 10), r.text, r.url || ''].map(csvCell).join(','));
        lines.push('', csvCell('Flags are AI suggestions for a person to review, not findings. Shown at confidence ' + minConf + '% or higher. Last ' + days + ' days.'));
        return new Response(lines.join('\r\n'), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="risk-summary.csv"', 'Cache-Control': 'no-store' } });
    }
    const totals = {};
    for (const k of Object.keys(counts)) for (const [l, n] of Object.entries(counts[k])) totals[l] = (totals[l] || 0) + n;
    return json({ days, minConf, counts, totals, items: page, hasMore: items.length > limit, labels: RISK_LABELS, canEdit: data.auth.role === 'owner' }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPatch({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const conf = clampConf(b.minConf);
    if (conf === null) return json({ error: 'Choose a confidence between 1 and 100.' }, 400);
    const old = data.auth.org.riskMinConf ?? 60;
    await env.DB.prepare('UPDATE orgs SET risk_min_conf = ? WHERE id = ?').bind(conf, data.auth.org.id).run();
    await auditAs(env, data, request, 'risk.threshold', null, `minimum confidence ${old} -> ${conf}`);
    return json({ ok: true, minConf: conf });
}
