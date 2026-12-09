import { aveMessage, aveTerm } from '../_lib/amecrules.js';
import { json } from '../_lib/intel.js';
import { loadClient, canAccessClientId } from '../_lib/clientaccess.js';
import { requireOwner } from '../_lib/roles.js';
import { STAGES, STAGE_LABELS, loadIndicators } from '../_lib/indicators.js';

const MAX_INDICATORS = 40;   // per organisation
const MAX_VALUES = 500;      // per indicator

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

async function ownClient(env, auth, clientId) {
    if (!clientId) return { ok: true, id: null };
    const c = await loadClient(env, auth, clientId, { columns: 'id' });
    return c ? { ok: true, id: c.id } : { ok: false };
}

function parseTarget(b) {
    const comparator = b.comparator || null;
    if (b.target === undefined || b.target === null || b.target === '') return comparator ? { error: 'Add a target, or leave the goal blank.' } : { comparator: null, target: null };
    const target = Number(b.target);
    if (!Number.isFinite(target) || Math.abs(target) > 1e12) return { error: 'The target must be a number.' };
    if (!['atleast', 'atmost'].includes(comparator)) return { error: 'Choose "at least" or "at most" for the target.' };
    return { comparator, target };
}

// GET    /api/indicators?clientId=...   -> indicators with their latest value, history and status. Without clientId: organisation-level ones.
// POST   /api/indicators { stage, name, unit?, comparator?, target?, clientId? }
// PATCH  /api/indicators?id=... { name?, unit?, comparator?, target? }
// DELETE /api/indicators?id=...         -> owners only; removes its values too
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const clientId = new URL(request.url).searchParams.get('clientId');
    const c = await ownClient(env, data.auth, clientId);
    if (!c.ok) return json({ error: 'Not found.' }, 404);
    return json({ indicators: await loadIndicators(env.DB, orgId, c.id), stages: STAGES.map((s) => ({ key: s, label: STAGE_LABELS[s] })), canDelete: data.auth.role === 'owner' }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const name = clip(b.name, 80), unit = clip(b.unit, 20);
    if (!name) return json({ error: 'Give the indicator a name.' }, 400);
    { const bad = aveTerm(name + ' ' + unit); if (bad) return json({ error: aveMessage(bad), code: 'ave_refused' }, 400); }
    if (!STAGES.includes(b.stage)) return json({ error: 'Choose a stage: input, activity, out-take, outcome or impact.' }, 400);
    const t = parseTarget(b);
    if (t.error) return json({ error: t.error }, 400);
    const c = await ownClient(env, data.auth, b.clientId);
    if (!c.ok) return json({ error: 'Unknown client.' }, 400);
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM indicators WHERE org_id = ?').bind(orgId).first();
    if (count.n >= MAX_INDICATORS) return json({ error: `Limit of ${MAX_INDICATORS} indicators reached.` }, 400);
    const dup = await env.DB.prepare(`SELECT id FROM indicators WHERE org_id = ? AND ${c.id ? 'client_id = ?' : 'client_id IS NULL'} AND stage = ? AND LOWER(name) = ?`)
        .bind(...(c.id ? [orgId, c.id] : [orgId]), b.stage, name.toLowerCase()).first();
    if (dup) return json({ error: 'You already have an indicator with that name at this stage.' }, 409);

    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO indicators (id, org_id, client_id, stage, name, unit, comparator, target, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, c.id, b.stage, name, unit || null, t.comparator, t.target, data.auth.user.id, Math.floor(Date.now() / 1000)).run();
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT * FROM indicators WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur || !(await canAccessClientId(env, data.auth, cur.client_id))) return json({ error: 'Not found.' }, 404);
    const name = b.name !== undefined ? clip(b.name, 80) : cur.name;
    if (!name) return json({ error: 'Give the indicator a name.' }, 400);
    { const bad = aveTerm(name + ' ' + (b.unit !== undefined ? clip(b.unit, 20) : '')); if (bad) return json({ error: aveMessage(bad), code: 'ave_refused' }, 400); }
    const unit = b.unit !== undefined ? clip(b.unit, 20) : cur.unit;
    let comparator = cur.comparator, target = cur.target;
    if (b.target !== undefined || b.comparator !== undefined) {
        const t = parseTarget({ comparator: b.comparator !== undefined ? b.comparator : cur.comparator, target: b.target !== undefined ? b.target : cur.target });
        if (t.error) return json({ error: t.error }, 400);
        comparator = t.comparator; target = t.target;
    }
    await env.DB.prepare('UPDATE indicators SET name = ?, unit = ?, comparator = ?, target = ? WHERE id = ? AND org_id = ?').bind(name, unit || null, comparator, target, id, orgId).run();
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const orgId = data.auth.org.id;
    const own = await env.DB.prepare('SELECT client_id FROM indicators WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (own && !(await canAccessClientId(env, data.auth, own.client_id))) return json({ error: 'Not found.' }, 404);
    const res = await env.DB.prepare('DELETE FROM indicators WHERE id = ? AND org_id = ?').bind(id, orgId).run();
    if (!res.meta || !res.meta.changes) return json({ error: 'Not found.' }, 404);
    await env.DB.prepare('DELETE FROM indicator_values WHERE indicator_id = ? AND org_id = ?').bind(id, orgId).run();
    return json({ ok: true });
}

export { MAX_VALUES };
