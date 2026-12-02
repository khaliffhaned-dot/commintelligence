import { aveMessage, aveTerm } from '../_lib/amecrules.js';
import { SECTORS, AUDIENCES, METRICS, json } from '../_lib/intel.js';
import { computeObjective } from '../_lib/measure.js';
import { ALL_TIME_DAYS } from '../_lib/watchlist.js';
import { requireOwner } from '../_lib/roles.js';
import { clientScope, loadClient, canAccessClientId } from '../_lib/clientaccess.js';

const MAX_OBJECTIVES = 50;

// GET /api/objectives -> objectives with their current measured value and status
export async function onRequestGet({ request, env, data }) {
    if (!env.DB) return json({ error: 'Missing D1 (DB) binding.' }, 500);
    const clientId = new URL(request.url).searchParams.get('clientId');
    const sc = clientScope(data.auth, 'o.client_id');
    const { results } = await env.DB.prepare(
        `SELECT o.*, c.name AS client_name FROM objectives o LEFT JOIN clients c ON c.id = o.client_id AND c.org_id = o.org_id
         WHERE o.org_id = ?${clientId ? ' AND o.client_id = ?' : ''} AND ${sc.clause} ORDER BY o.created_at DESC`,
    ).bind(...(clientId ? [data.auth.org.id, clientId] : [data.auth.org.id]), ...sc.args).all();
    const withValues = await Promise.all(results.map(async (o) => ({ ...o, ...(await computeObjective(env.DB, o)) })));
    return json({ objectives: withValues }, 200, { 'Cache-Control': 'no-store' });
}

// POST /api/objectives  { name, metric, comparator, target, sector?, audience?, days, clientId? }
// With clientId the objective is measured on that client's own mentions (its watchlist); without it, on all stored coverage.
export async function onRequestPost({ request, env, data }) {
    if (!env.DB) return json({ error: 'Missing D1 (DB) binding.' }, 500);
    const denied = requireOwner(data);
    if (denied) return denied;
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }

    const name = String(b.name || '').trim().slice(0, 120);
    { const bad = aveTerm(name); if (bad) return json({ error: aveMessage(bad), code: 'ave_refused' }, 400); }
    const target = Number(b.target);
    const days = Math.round(Number(b.days));
    const sector = b.sector || null, audience = b.audience || null;
    if (!name) return json({ error: 'Give the objective a name.' }, 400);
    if (!Object.keys(METRICS).includes(b.metric)) return json({ error: 'Unknown metric.' }, 400);
    if (!['atleast', 'atmost'].includes(b.comparator)) return json({ error: 'Comparator must be atleast or atmost.' }, 400);
    if (!Number.isFinite(target)) return json({ error: 'Target must be a number.' }, 400);
    if (!(days >= 1 && days <= ALL_TIME_DAYS)) return json({ error: `Window must be 1-${ALL_TIME_DAYS} days (up to all time).` }, 400);
    if (sector && !SECTORS.includes(sector)) return json({ error: 'Unknown sector.' }, 400);
    if (audience && !AUDIENCES.includes(audience)) return json({ error: 'Unknown audience.' }, 400);

    let clientId = null;
    if (b.clientId) {
        const cl = await loadClient(env, data.auth, b.clientId, { columns: 'id, watchlist' });
        if (!cl) return json({ error: 'Unknown client.' }, 400);
        if (!cl.watchlist) return json({ error: 'Set up this client\'s watchlist first (Dashboard, Client Coverage), so there is coverage to measure.' }, 400);
        clientId = cl.id;
    }
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM objectives WHERE org_id = ?').bind(data.auth.org.id).first();
    if (count.n >= MAX_OBJECTIVES) return json({ error: `Limit of ${MAX_OBJECTIVES} objectives reached.` }, 400);

    const id = crypto.randomUUID();
    await env.DB.prepare(
        'INSERT INTO objectives (id, org_id, client_id, name, metric, comparator, target, sector, audience, days, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    ).bind(id, data.auth.org.id, clientId, name, b.metric, b.comparator, target, sector, audience, days, Math.floor(Date.now() / 1000)).run();
    return json({ ok: true, id });
}

// DELETE /api/objectives?id=...
export async function onRequestDelete({ request, env, data }) {
    if (!env.DB) return json({ error: 'Missing D1 (DB) binding.' }, 500);
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const own = await env.DB.prepare('SELECT client_id FROM objectives WHERE id = ? AND org_id = ?').bind(id, data.auth.org.id).first();
    if (own && !(await canAccessClientId(env, data.auth, own.client_id))) return json({ error: 'Not found.' }, 404);
    const res = await env.DB.prepare('DELETE FROM objectives WHERE id = ? AND org_id = ?').bind(id, data.auth.org.id).run();
    // Same answer whether the id never existed or belongs to another organisation, so ids cannot be probed across tenants.
    if (!res.meta || !res.meta.changes) return json({ error: 'Not found.' }, 404);
    return json({ ok: true });
}

// PATCH /api/objectives?id=...  { name?, metric?, comparator?, target?, days?, sector?, audience? }   -> owner only
export async function onRequestPatch({ request, env, data }) {
    if (!env.DB) return json({ error: 'Missing D1 (DB) binding.' }, 500);
    const denied = requireOwner(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT * FROM objectives WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur || !(await canAccessClientId(env, data.auth, cur.client_id))) return json({ error: 'Not found.' }, 404);

    const name = b.name !== undefined ? String(b.name || '').trim().slice(0, 120) : cur.name;
    { const bad = aveTerm(name); if (bad) return json({ error: aveMessage(bad), code: 'ave_refused' }, 400); }
    const metric = b.metric !== undefined ? b.metric : cur.metric;
    const comparator = b.comparator !== undefined ? b.comparator : cur.comparator;
    const target = b.target !== undefined ? Number(b.target) : cur.target;
    const days = b.days !== undefined ? Math.round(Number(b.days)) : cur.days;
    const sector = b.sector !== undefined ? (b.sector || null) : cur.sector;
    const audience = b.audience !== undefined ? (b.audience || null) : cur.audience;
    if (!name) return json({ error: 'Give the objective a name.' }, 400);
    if (!Object.keys(METRICS).includes(metric)) return json({ error: 'Unknown metric.' }, 400);
    if (!['atleast', 'atmost'].includes(comparator)) return json({ error: 'Comparator must be atleast or atmost.' }, 400);
    if (!Number.isFinite(target)) return json({ error: 'Target must be a number.' }, 400);
    if (!(days >= 1 && days <= ALL_TIME_DAYS)) return json({ error: `Window must be 1-${ALL_TIME_DAYS} days (up to all time).` }, 400);
    if (sector && !SECTORS.includes(sector)) return json({ error: 'Unknown sector.' }, 400);
    if (audience && !AUDIENCES.includes(audience)) return json({ error: 'Unknown audience.' }, 400);

    await env.DB.prepare('UPDATE objectives SET name = ?, metric = ?, comparator = ?, target = ?, days = ?, sector = ?, audience = ? WHERE id = ? AND org_id = ?')
        .bind(name, metric, comparator, target, days, sector, audience, id, orgId).run();
    return json({ ok: true });
}
