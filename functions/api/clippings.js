import { json } from '../_lib/intel.js';
import { clientScope, loadClient } from '../_lib/clientaccess.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { body, campaignInOrg, now } from '../_lib/workflow.js';
import { matchSql, parseQuery } from '../_lib/query.js';
import { CSV_HEAD, KINDS, KIND_LABELS, SENTIMENTS, cleanClipping, csvRow } from '../_lib/clippings.js';

// Clippings library: print, TV, radio, video, audio, social and web clippings kept for a client.
// GET    /api/clippings[?kind=&clientId=&campaignId=&sentiment=&from=YYYY-MM-DD&to=&q=][&format=csv]   -> { clippings, stats }
// GET    /api/clippings?id=                                  -> { clipping, transcript? }
// POST   /api/clippings { kind, title, outlet?, programme?, section?, airedAt?, durationSec?, language?, url?, audienceFigure?, audienceSource?, sentiment?, notes?, clientId?, campaignId?, fileName?, fileSha256? }
// POST   /api/clippings?fromTranscript=<audio transcript id>  { clientId? }   -> a clipping from an audio or video transcript, with its AI summary (an estimate)
// POST   /api/clippings?case=<clipping id>                    -> opens a Verify case file from the clipping and links it
// PATCH  /api/clippings?id=  { ...fields }
// DELETE /api/clippings?id=                                   owner only
// q uses the same plain syntax as search: a b, a OR b, "a phrase", -word. Sentiment is set by a person. A figure entered must name its source.
const MAX = 5000;

const SELECT = `SELECT c.*, cl.name AS client_name, v.status AS case_status, cp.name AS campaign_name
    FROM clippings c LEFT JOIN clients cl ON cl.id = c.client_id AND cl.org_id = c.org_id
    LEFT JOIN verification_cases v ON v.id = c.case_id AND v.org_id = c.org_id
    LEFT JOIN campaigns cp ON cp.id = c.campaign_id AND cp.org_id = c.org_id`;
const parseTopics = (s) => { try { const t = JSON.parse(s); return Array.isArray(t) ? t.map(String).slice(0, 10) : []; } catch { return []; } };
const shape = (r) => ({
    id: r.id, kind: r.kind, title: r.title, outlet: r.outlet, programme: r.programme, section: r.section, airedAt: r.aired_at, durationSec: r.duration_sec, language: r.language, url: r.url,
    audienceFigure: r.audience_figure, audienceSource: r.audience_source, sentiment: r.sentiment, aiSummary: r.ai_summary, aiTopics: parseTopics(r.ai_topics), transcriptId: r.transcript_id,
    caseId: r.case_id, caseStatus: r.case_status || null, clientId: r.client_id, clientName: r.client_name || null, campaignId: r.campaign_id, campaignName: r.campaign_name || null,
    fileName: r.file_name, fileSha256: r.file_sha256, notes: r.notes, createdByName: r.created_by_name, createdAt: r.created_at, updatedAt: r.updated_at,
});

async function checkLinks(env, data, b) {
    let clientId = null, campaignId = null;
    if (b.clientId) { const c = await loadClient(env, data.auth, b.clientId, { columns: 'id' }); if (!c) return { error: 'Choose one of your clients.', status: 404 }; clientId = c.id; }
    if (b.campaignId) { if (!(await campaignInOrg(env, data.auth.org.id, b.campaignId))) return { error: 'That campaign was not found.', status: 404 }; campaignId = String(b.campaignId); }
    return { clientId, campaignId };
}

export async function onRequestGet({ request, env, data }) {
    const q = new URL(request.url).searchParams, orgId = data.auth.org.id;
    if (q.get('id')) {
        const r = await env.DB.prepare(`${SELECT} WHERE c.id = ? AND c.org_id = ?`).bind(q.get('id'), orgId).first();
        if (!r) return json({ error: 'Not found.' }, 404);
        let transcript = null;
        if (r.transcript_id) {
            const t = await env.DB.prepare('SELECT id, source, kind, duration_sec AS durationSec, segments FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(r.transcript_id, orgId).first();
            if (t) { let segs = []; try { segs = JSON.parse(t.segments); } catch { /* none */ } transcript = { id: t.id, source: t.source, kind: t.kind, durationSec: t.durationSec, segments: (Array.isArray(segs) ? segs : []).slice(0, 400) }; }
        }
        return json({ clipping: shape(r), transcript }, 200, { 'Cache-Control': 'no-store' });
    }
    const sc = clientScope(data.auth, 'c.client_id');
    const where = [`c.org_id = ?`, sc.clause], args = [orgId, ...sc.args];
    if (KINDS.includes(q.get('kind'))) { where.push('c.kind = ?'); args.push(q.get('kind')); }
    if (SENTIMENTS.includes(q.get('sentiment'))) { where.push('c.sentiment = ?'); args.push(q.get('sentiment')); }
    if (q.get('clientId')) { where.push('c.client_id = ?'); args.push(q.get('clientId')); }
    if (q.get('campaignId')) { where.push('c.campaign_id = ?'); args.push(q.get('campaignId')); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('from') || '')) { where.push('c.aired_at >= ?'); args.push(q.get('from')); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get('to') || '')) { where.push('c.aired_at <= ?'); args.push(q.get('to') + 'T23:59:59'); }
    if (q.get('q')) {
        const p = parseQuery(q.get('q'));
        const m = matchSql("(COALESCE(c.title,'') || ' ' || COALESCE(c.outlet,'') || ' ' || COALESCE(c.programme,'') || ' ' || COALESCE(c.notes,'') || ' ' || COALESCE(c.ai_summary,'') || ' ' || COALESCE(c.ai_topics,''))", p);
        where.push(m.clause); args.push(...m.args);
    }
    const { results } = await env.DB.prepare(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY COALESCE(c.aired_at, '') DESC, c.created_at DESC LIMIT 500`).bind(...args).all();

    if (q.get('format') === 'csv') {
        const csv = '﻿' + [CSV_HEAD.map((h) => '"' + h + '"').join(','), ...results.map(csvRow)].join('\r\n') + '\r\n';
        return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="prvail-clippings.csv"', 'Cache-Control': 'no-store' } });
    }
    const stats = { total: results.length, byKind: {}, bySentiment: { Positive: 0, Neutral: 0, Negative: 0, Untagged: 0 }, enteredAudience: 0, withAudience: 0 };
    for (const r of results) {
        stats.byKind[r.kind] = (stats.byKind[r.kind] || 0) + 1;
        stats.bySentiment[r.sentiment || 'Untagged']++;
        if (r.audience_figure) { stats.enteredAudience += r.audience_figure; stats.withAudience++; }
    }
    return json({ clippings: results.map(shape), stats, kinds: KINDS.map((k) => ({ key: k, label: KIND_LABELS[k] })),
        notes: ['Audience figures are entered by your team and each names its source. They add up reach with overlap, so the total is a ceiling, not a count of people.', 'Sentiment is set by a person. Summaries copied from a transcript are AI estimates.'] }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const u = new URL(request.url).searchParams, orgId = data.auth.org.id;
    const { b, error } = await body(request); if (error) return error;
    const t = now();

    if (u.get('case')) {
        const c = await env.DB.prepare('SELECT * FROM clippings WHERE id = ? AND org_id = ?').bind(u.get('case'), orgId).first();
        if (!c) return json({ error: 'Not found.' }, 404);
        if (c.case_id) return json({ ok: true, caseId: c.case_id, existing: true });
        const mt = { print: 'print_clipping', tv: 'broadcast_clip', radio: 'broadcast_clip', video: 'video', audio: 'audio', social: 'social_post', web: 'web_article', other: 'other' }[c.kind] || 'other';
        const caseId = crypto.randomUUID();
        await env.DB.batch([
            env.DB.prepare('INSERT INTO verification_cases (id, org_id, title, media_type, source_name, source_url, captured_at, claim_text, excerpt, language, created_by, created_by_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
                .bind(caseId, orgId, c.title.slice(0, 200), mt, c.outlet || c.programme || null, c.url, c.aired_at, null, (c.ai_summary || c.notes || '').slice(0, 500) || null, c.language, data.auth.user.id, data.auth.user.name || data.auth.user.email, t, t),
            env.DB.prepare('UPDATE clippings SET case_id = ?, updated_at = ? WHERE id = ? AND org_id = ?').bind(caseId, t, c.id, orgId),
        ]);
        await auditAs(env, data, request, 'clipping.open_case', c.id, c.title.slice(0, 120));
        return json({ ok: true, caseId });
    }

    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM clippings WHERE org_id = ?').bind(orgId).first();
    if (n.n >= MAX) return json({ error: 'This organisation has reached its limit of clippings.' }, 400);
    const links = await checkLinks(env, data, b); if (links.error) return json({ error: links.error }, links.status);

    let input = b, transcriptId = null, summary = null, topics = null;
    if (u.get('fromTranscript')) {
        const tr = await env.DB.prepare('SELECT id, source, kind, language, duration_sec, summary, topics, created_at FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(u.get('fromTranscript'), orgId).first();
        if (!tr) return json({ error: 'That transcript was not found.' }, 404);
        const dup = await env.DB.prepare('SELECT id FROM clippings WHERE transcript_id = ? AND org_id = ?').bind(tr.id, orgId).first();
        if (dup) return json({ ok: true, id: dup.id, existing: true });
        transcriptId = tr.id; summary = tr.summary || null; topics = tr.topics || null;
        input = { kind: tr.kind === 'video' ? 'video' : 'audio', title: b.title || `${tr.source}: ${tr.kind === 'video' ? 'video' : 'audio'} clip`, outlet: tr.source, language: tr.language, durationSec: tr.duration_sec, airedAt: new Date(tr.created_at * 1000).toISOString().slice(0, 10), ...b };
    }
    const { v, error: bad } = cleanClipping(input); if (bad) return json({ error: bad }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare(`INSERT INTO clippings (id, org_id, client_id, campaign_id, kind, title, outlet, programme, section, aired_at, duration_sec, language, url, audience_figure, audience_source, sentiment, sentiment_set_by, ai_summary, ai_topics, transcript_id, file_name, file_sha256, notes, created_by, created_by_name, created_at, updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id, orgId, links.clientId, links.campaignId, v.kind, v.title, v.outlet, v.programme, v.section, v.airedAt, v.durationSec, v.language, v.url, v.audienceFigure, v.audienceSource, v.sentiment, v.sentiment ? data.auth.user.id : null,
            summary, topics, transcriptId, v.fileName, v.fileSha256, v.notes, data.auth.user.id, data.auth.user.name || data.auth.user.email, t, t).run();
    await auditAs(env, data, request, 'clipping.create', id, v.title.slice(0, 120));
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id') || '', orgId = data.auth.org.id;
    const { b, error } = await body(request); if (error) return error;
    const cur = await env.DB.prepare('SELECT * FROM clippings WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur) return json({ error: 'Not found.' }, 404);
    const { v, error: bad } = cleanClipping(b, cur); if (bad) return json({ error: bad }, 400);
    const links = await checkLinks(env, data, { clientId: b.clientId !== undefined ? b.clientId : cur.client_id, campaignId: b.campaignId !== undefined ? b.campaignId : cur.campaign_id });
    if (links.error) return json({ error: links.error }, links.status);
    const sentimentChanged = b.sentiment !== undefined && (b.sentiment || null) !== cur.sentiment;
    await env.DB.prepare('UPDATE clippings SET client_id = ?, campaign_id = ?, kind = ?, title = ?, outlet = ?, programme = ?, section = ?, aired_at = ?, duration_sec = ?, language = ?, url = ?, audience_figure = ?, audience_source = ?, sentiment = ?, sentiment_set_by = ?, file_name = ?, file_sha256 = ?, notes = ?, updated_at = ? WHERE id = ? AND org_id = ?')
        .bind(links.clientId, links.campaignId, v.kind, v.title, v.outlet, v.programme, v.section, v.airedAt, v.durationSec, v.language, v.url, v.audienceFigure, v.audienceSource, v.sentiment, sentimentChanged ? (v.sentiment ? data.auth.user.id : null) : cur.sentiment_set_by, v.fileName, v.fileSha256, v.notes, now(), id, orgId).run();
    await auditAs(env, data, request, 'clipping.update', id, v.title.slice(0, 120));
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id') || '';
    const r = await env.DB.prepare('DELETE FROM clippings WHERE id = ? AND org_id = ?').bind(id, data.auth.org.id).run();
    if (!r.meta.changes) return json({ error: 'Not found.' }, 404);
    await auditAs(env, data, request, 'clipping.delete', id, null);
    return json({ ok: true });
}
