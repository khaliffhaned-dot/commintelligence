import { json, validEmailOrEmpty } from '../_lib/outreach.js';

const MAX_CONTACTS = 1000; // per organisation

// GET    /api/contacts                 -> this organisation's media list
// POST   /api/contacts                 { name, outlet?, email?, beat?, notes? }
// DELETE /api/contacts?id=...          (also detaches the contact from its pitches)
export async function onRequestGet({ env, data }) {
    const { results } = await env.DB.prepare(
        `SELECT c.id, c.name, c.outlet, c.email, c.beat, c.notes, c.created_at AS createdAt,
                (SELECT COUNT(*) FROM pitches p WHERE p.contact_id = c.id AND p.org_id = c.org_id) AS pitches,
                (SELECT COUNT(*) FROM pitches p WHERE p.contact_id = c.id AND p.org_id = c.org_id AND p.status = 'Covered') AS covered
         FROM contacts c WHERE c.org_id = ? ORDER BY c.name COLLATE NOCASE LIMIT ?`,
    ).bind(data.auth.org.id, MAX_CONTACTS).all();
    return json({ contacts: results }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const clip = (v, n) => String(v || '').trim().slice(0, n);
    const name = clip(b.name, 120), outlet = clip(b.outlet, 120), email = clip(b.email, 254).toLowerCase();
    const beat = clip(b.beat, 120), notes = clip(b.notes, 1000);
    if (!name) return json({ error: 'Enter the contact\'s name.' }, 400);
    if (!validEmailOrEmpty(email)) return json({ error: 'Enter a valid email address or leave it blank.' }, 400);

    const orgId = data.auth.org.id;
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM contacts WHERE org_id = ?').bind(orgId).first();
    if (count.n >= MAX_CONTACTS) return json({ error: `Limit of ${MAX_CONTACTS} contacts reached.` }, 400);
    if (email) {
        const dup = await env.DB.prepare('SELECT id FROM contacts WHERE org_id = ? AND email = ?').bind(orgId, email).first();
        if (dup) return json({ error: 'A contact with this email is already in your list.' }, 409);
    }

    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO contacts (id, org_id, name, outlet, email, beat, notes, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(id, orgId, name, outlet || null, email || null, beat || null, notes || null, Math.floor(Date.now() / 1000)).run();
    return json({ ok: true, id });
}

export async function onRequestDelete({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const orgId = data.auth.org.id;
    const res = await env.DB.prepare('DELETE FROM contacts WHERE id = ? AND org_id = ?').bind(id, orgId).run();
    if (!res.meta || !res.meta.changes) return json({ error: 'Not found.' }, 404);
    await env.DB.prepare('UPDATE pitches SET contact_id = NULL WHERE contact_id = ? AND org_id = ?').bind(id, orgId).run();
    return json({ ok: true });
}
