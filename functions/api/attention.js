// GET /api/attention
// Ranked list of what needs a person today: 3R issues naming clients, overdue pitch follow-ups,
// pending external approvals, and high-confidence risk flags. Advisory only — nothing is automated.
// Each item carries a suggested primary action the UI can offer.

import { json } from '../_lib/intel.js';
import { clientScope } from '../_lib/clientaccess.js';
import { compile, parseStored, withClientName } from '../_lib/watchlist.js';
import { detect3R } from '../_lib/r3.js';
import { RISKS } from '../_lib/risk.js';

const DAY = 86400;
const MAX_ITEMS = 12;

function agoLabel(ts) {
    const m = Math.round((Date.now() / 1000 - ts) / 60);
    if (m < 60) return m + ' min ago';
    if (m < 2880) return Math.round(m / 60) + ' h ago';
    return Math.round(m / 1440) + ' d ago';
}

export async function onRequestGet({ env, data }) {
    const orgId = data.auth.org.id;
    const now = Math.floor(Date.now() / 1000);
    const since24 = now - DAY;
    const items = [];

    // 1. 3R issues in the last 24h that name a client of this organisation
    try {
        const { results: rows } = await env.DB.prepare(
            'SELECT id, title, url, source, published_at AS publishedAt FROM items WHERE published_at >= ? ORDER BY published_at DESC LIMIT 800'
        ).bind(since24).all();
        const sc = clientScope(data.auth, 'c.id');
        const { results: clients } = await env.DB.prepare(
            `SELECT c.id, c.name, c.watchlist FROM clients c WHERE c.org_id = ? AND c.archived_at IS NULL AND ${sc.clause} LIMIT 100`
        ).bind(orgId, ...sc.args).all();
        const watch = clients.map((c) => ({
            id: c.id, name: c.name,
            re: compile(withClientName(parseStored(c.watchlist), c.name)),
        }));
        for (const r of rows) {
            const d = detect3R(r.title);
            if (!d || !d.heated) continue;
            const named = watch.filter((c) => c.re.include && c.re.include.test(r.title) && !(c.re.exclude && c.re.exclude.test(r.title)));
            if (!named.length) continue;
            items.push({
                kind: 'r3',
                priority: 1,
                title: r.title.slice(0, 200),
                detail: `3R issue naming ${named.map((c) => c.name).join(', ')} · ${r.source || 'Unknown'} · ${agoLabel(r.publishedAt)}`,
                url: r.url,
                action: 'Draft holding',
                actionHint: 'holding',
                meta: { itemId: r.id, clientIds: named.map((c) => c.id), cats: d.cats },
            });
        }
    } catch (e) { console.error('attention r3', e && e.message); }

    // 2. Overdue pitch follow-ups
    try {
        const sc = clientScope(data.auth, 'p.client_id');
        const { results: pitches } = await env.DB.prepare(
            `SELECT p.id, p.subject, p.followup_at AS followupAt, cl.name AS clientName, c.name AS contactName
             FROM pitches p
             LEFT JOIN clients cl ON cl.id = p.client_id AND cl.org_id = p.org_id
             LEFT JOIN contacts c ON c.id = p.contact_id AND c.org_id = p.org_id
             WHERE p.org_id = ? AND p.status = 'Sent' AND p.followup_at IS NOT NULL AND p.followup_at <= ? AND ${sc.clause}
             ORDER BY p.followup_at ASC LIMIT 8`
        ).bind(orgId, now, ...sc.args).all();
        for (const p of pitches) {
            const days = Math.max(0, Math.floor((now - p.followupAt) / DAY));
            items.push({
                kind: 'pitch',
                priority: 2,
                title: p.subject.slice(0, 160),
                detail: `Follow-up ${days === 0 ? 'due today' : days + ' day' + (days === 1 ? '' : 's') + ' overdue'}${p.clientName ? ' · ' + p.clientName : ''}${p.contactName ? ' · ' + p.contactName : ''}`,
                action: 'Follow up',
                actionHint: 'pitch',
                meta: { pitchId: p.id },
            });
        }
    } catch (e) { console.error('attention pitches', e && e.message); }

    // 3. Pending approvals (external drafts and other requests waiting on the current user)
    try {
        const { results: approvals } = await env.DB.prepare(
            `SELECT a.id, a.title, a.created_at AS createdAt, u.name AS requestedByName
             FROM approvals a
             LEFT JOIN users u ON u.id = a.requested_by
             JOIN approval_steps s ON s.approval_id = a.id AND s.org_id = a.org_id AND s.status = 'pending'
             WHERE a.org_id = ? AND a.status = 'pending' AND s.approver_id = ?
             ORDER BY a.created_at ASC LIMIT 6`
        ).bind(orgId, data.auth.user.id).all();
        for (const a of approvals) {
            items.push({
                kind: 'approval',
                priority: 2,
                title: String(a.title || 'Approval needed').slice(0, 160),
                detail: `Waiting on you · requested by ${a.requestedByName || 'someone'} · ${agoLabel(a.createdAt)}`,
                action: 'Review',
                actionHint: 'approval',
                meta: { approvalId: a.id },
            });
        }
    } catch (e) { console.error('attention approvals', e && e.message); }

    // 4. High-confidence risk flags in the last 24h (news only for speed)
    try {
        const minConf = data.auth.org.riskMinConf ?? 60;
        const { results: risks } = await env.DB.prepare(
            `SELECT id, title, url, source, published_at AS publishedAt, risk, risk_conf AS riskConf
             FROM items WHERE published_at >= ? AND risk IS NOT NULL AND risk != 'none' AND risk_conf >= ?
             ORDER BY risk_conf DESC, published_at DESC LIMIT 6`
        ).bind(since24, minConf).all();
        for (const r of risks) {
            if (!RISKS.includes(r.risk)) continue;
            items.push({
                kind: 'risk',
                priority: 3,
                title: r.title.slice(0, 200),
                // No category or confidence here: the screen shows both in the advisory badge, and says it twice otherwise.
                detail: `${r.source || 'Unknown'} · ${agoLabel(r.publishedAt)}`,
                url: r.url,
                action: 'Open case',
                actionHint: 'case',
                meta: { itemId: r.id, risk: r.risk, riskConf: r.riskConf },
            });
        }
    } catch (e) { console.error('attention risk', e && e.message); }

    // Rank: priority first, then most recent-looking
    items.sort((a, b) => a.priority - b.priority);
    const ranked = items.slice(0, MAX_ITEMS);

    return json({
        generatedAt: now,
        count: ranked.length,
        items: ranked,
        note: 'Advisory only. Flags and tags are prompts for a person, not findings. Read the original before acting.',
    }, 200, { 'Cache-Control': 'no-store' });
}
