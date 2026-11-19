import { json } from '../_lib/intel.js';
import { canAccessClientId } from '../_lib/clientaccess.js';
import { MAX_VALUES } from './indicators.js';

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const DAY = 86400000;

/** YYYY-MM-DD that is a real calendar date and not more than a day in the future. */
function validDate(s, now = Date.now()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
    const t = Date.parse(s + 'T00:00:00Z');
    if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s) return false;
    return t <= now + DAY && t >= Date.UTC(2000, 0, 1);
}

// POST   /api/indicator-values { indicatorId, value, date, note? }   -> record a value for a date (replaces one already entered for that date)
// DELETE /api/indicator-values?id=...                                -> remove a value (its author or an owner)
export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const ind = await env.DB.prepare('SELECT id, client_id FROM indicators WHERE id = ? AND org_id = ?').bind(String(b.indicatorId || ''), orgId).first();
    if (!ind || !(await canAccessClientId(env, data.auth, ind.client_id))) return json({ error: 'Unknown indicator.' }, 404);
    const value = Number(b.value);
    if (b.value === '' || b.value === null || b.value === undefined || !Number.isFinite(value) || Math.abs(value) > 1e12) return json({ error: 'Enter the value as a number.' }, 400);
    if (!validDate(b.date)) return json({ error: 'Enter the date the value applies to (not in the future).' }, 400);
    const note = clip(b.note, 200);

    const same = await env.DB.prepare('SELECT id FROM indicator_values WHERE indicator_id = ? AND org_id = ? AND on_date = ?').bind(ind.id, orgId, b.date).first();
    const now = Math.floor(Date.now() / 1000);
    if (same) {
        await env.DB.prepare('UPDATE indicator_values SET value = ?, note = ?, created_by = ?, created_at = ? WHERE id = ? AND org_id = ?').bind(value, note || null, data.auth.user.id, now, same.id, orgId).run();
        return json({ ok: true, id: same.id, replaced: true });
    }
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM indicator_values WHERE indicator_id = ? AND org_id = ?').bind(ind.id, orgId).first();
    if (count.n >= MAX_VALUES) return json({ error: `Limit of ${MAX_VALUES} values per indicator reached.` }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO indicator_values (id, indicator_id, org_id, value, on_date, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(id, ind.id, orgId, value, b.date, note || null, data.auth.user.id, now).run();
    return json({ ok: true, id });
}

export async function onRequestDelete({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const orgId = data.auth.org.id;
    const row = await env.DB.prepare('SELECT id, created_by FROM indicator_values WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    const owner = row && await env.DB.prepare('SELECT i.client_id FROM indicators i JOIN indicator_values v ON v.indicator_id = i.id WHERE v.id = ? AND v.org_id = ?').bind(id, orgId).first();
    if (!row || (owner && !(await canAccessClientId(env, data.auth, owner.client_id)))) return json({ error: 'Not found.' }, 404);
    if (data.auth.role !== 'owner' && row.created_by !== data.auth.user.id) return json({ error: 'Only the person who entered a value, or an owner, can remove it.' }, 403);
    await env.DB.prepare('DELETE FROM indicator_values WHERE id = ? AND org_id = ?').bind(id, orgId).run();
    return json({ ok: true });
}
