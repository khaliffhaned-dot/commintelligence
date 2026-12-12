import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { canAccessClientId, clientScope } from '../_lib/clientaccess.js';
import { body, campaignInOrg, clip, day, now } from '../_lib/workflow.js';
import { CHANNELS, PLAN_STATUSES } from '../_lib/marketing.js';

// Content calendar. Plan and draft only: nothing is posted from here.
// GET    /api/content-plan?from=YYYY-MM-DD&to=YYYY-MM-DD[&clientId=]  -> { items }
// POST   /api/content-plan   { title, plannedOn, channel?, status?, clientId?, campaignId?, owner?, caption?, notes? }
// PATCH  /api/content-plan?id=  any of the same fields
// DELETE /api/content-plan?id=
const MAX_ITEMS = 5000;
const COLS = `id, client_id AS clientId, campaign_id AS campaignId, title, channel, planned_on AS plannedOn, status, owner, caption, notes, updated_at AS updatedAt`;

export async function onRequestGet({ request, env, data }) {
    const u = new URL(request.url), auth = data.auth;
    const from = day(u.searchParams.get('from')), to = day(u.searchParams.get('to'));
    if (!from || !to || to < from) return json({ error: 'Give from and to dates (YYYY-MM-DD).' }, 400);
    const sc = clientScope(auth, 'client_id');
    const args = [auth.org.id, from, to, ...sc.args];
    let sql = `SELECT ${COLS} FROM content_plan WHERE org_id = ? AND planned_on >= ? AND planned_on <= ? AND ${sc.clause}`;
    const cid = u.searchParams.get('clientId');
    if (cid) { sql += ' AND client_id = ?'; args.push(cid); }
    const { results } = await env.DB.prepare(sql + ' ORDER BY planned_on, created_at LIMIT 1000').bind(...args).all();
    return json({ items: results }, 200, { 'Cache-Control': 'no-store' });
}

async function fields(env, data, b, cur = {}) {
    const title = b.title !== undefined ? clip(b.title, 200) : cur.title;
    if (!title) return { error: 'Give the post a title.' };
    const plannedOn = b.plannedOn !== undefined ? day(b.plannedOn) : cur.planned_on;
    if (!plannedOn) return { error: 'Choose a valid date.' };
    const channel = b.channel !== undefined ? String(b.channel).toLowerCase() : cur.channel || 'other';
    if (!CHANNELS.includes(channel)) return { error: 'Unknown channel.' };
    const status = b.status !== undefined ? String(b.status) : cur.status || 'idea';
    if (!PLAN_STATUSES.includes(status)) return { error: 'Status must be idea, drafting, ready or posted.' };
    let clientId = cur.client_id || null;
    if (b.clientId !== undefined) {
        if (b.clientId && !(await canAccessClientId(env, data.auth, b.clientId))) return { error: 'Client not found.', status: 404 };
        clientId = b.clientId || null;
    }
    let campaignId = cur.campaign_id || null;
    if (b.campaignId !== undefined) {
        if (b.campaignId && !(await campaignInOrg(env, data.auth.org.id, b.campaignId))) return { error: 'Campaign not found.', status: 404 };
        campaignId = b.campaignId || null;
    }
    const owner = b.owner !== undefined ? clip(b.owner, 80) || null : cur.owner || null;
    const caption = b.caption !== undefined ? clip(b.caption, 4000) || null : cur.caption || null;
    const notes = b.notes !== undefined ? clip(b.notes, 2000) || null : cur.notes || null;
    return { v: { title, plannedOn, channel, status, clientId, campaignId, owner, caption, notes } };
}

export async function onRequestPost({ request, env, data }) {
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    const f = await fields(env, data, b); if (f.error) return json({ error: f.error }, f.status || 400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM content_plan WHERE org_id = ?').bind(orgId).first();
    if (n.n >= MAX_ITEMS) return json({ error: `Up to ${MAX_ITEMS} planned posts. Delete old ones first.` }, 409);
    const id = crypto.randomUUID(), t = now(), v = f.v;
    await env.DB.prepare('INSERT INTO content_plan (id, org_id, client_id, campaign_id, title, channel, planned_on, status, owner, caption, notes, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, v.clientId, v.campaignId, v.title, v.channel, v.plannedOn, v.status, v.owner, v.caption, v.notes, data.auth.user.id, t, t).run();
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id') || '';
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT * FROM content_plan WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur || !(await canAccessClientId(env, data.auth, cur.client_id))) return json({ error: 'Post not found.' }, 404);
    const f = await fields(env, data, b, cur); if (f.error) return json({ error: f.error }, f.status || 400);
    const v = f.v;
    await env.DB.prepare('UPDATE content_plan SET client_id = ?, campaign_id = ?, title = ?, channel = ?, planned_on = ?, status = ?, owner = ?, caption = ?, notes = ?, updated_at = ? WHERE id = ? AND org_id = ?')
        .bind(v.clientId, v.campaignId, v.title, v.channel, v.plannedOn, v.status, v.owner, v.caption, v.notes, now(), id, orgId).run();
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id') || '';
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT id, client_id, title FROM content_plan WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur || !(await canAccessClientId(env, data.auth, cur.client_id))) return json({ error: 'Post not found.' }, 404);
    await env.DB.prepare('DELETE FROM content_plan WHERE id = ? AND org_id = ?').bind(id, orgId).run();
    await auditAs(env, data, request, 'content_plan.delete', String(cur.title).slice(0, 120), null);
    return json({ ok: true });
}
