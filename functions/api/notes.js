import { json } from '../_lib/intel.js';
import { LIMITS, NOTE_TYPES, body, clip, now } from '../_lib/workflow.js';

// Notes on a campaign, task, contact or pitch: a short running record the team can read.
// GET    /api/notes?type=campaign&id=...   -> { notes } oldest first
// POST   /api/notes                        { type, id, body }
// DELETE /api/notes?id=...                 the author or an owner
const TABLE = { campaign: 'campaigns', task: 'tasks', contact: 'contacts', pitch: 'pitches' };

async function exists(env, orgId, type, id) {
    if (!NOTE_TYPES.includes(type) || !id) return false;
    return !!(await env.DB.prepare(`SELECT 1 AS ok FROM ${TABLE[type]} WHERE id = ? AND org_id = ?`).bind(String(id), orgId).first());
}

export async function onRequestGet({ request, env, data }) {
    const q = new URL(request.url).searchParams, orgId = data.auth.org.id;
    const type = q.get('type'), id = q.get('id');
    if (!(await exists(env, orgId, type, id))) return json({ error: 'Not found.' }, 404);
    const { results } = await env.DB.prepare(
        `SELECT n.id, n.body, n.author_id AS authorId, u.name AS authorName, n.created_at AS createdAt FROM notes n LEFT JOIN users u ON u.id = n.author_id
         WHERE n.org_id = ? AND n.entity_type = ? AND n.entity_id = ? ORDER BY n.created_at ASC LIMIT 300`,
    ).bind(orgId, type, id).all();
    return json({ notes: results }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    if (!(await exists(env, orgId, b.type, b.id))) return json({ error: 'Not found.' }, 404);
    const text = clip(b.body, LIMITS.note);
    if (!text) return json({ error: 'Write the note.' }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO notes (id, org_id, entity_type, entity_id, body, author_id, created_at) VALUES (?,?,?,?,?,?,?)')
        .bind(id, orgId, b.type, String(b.id), text, data.auth.user.id, now()).run();
    return json({ ok: true, id });
}

export async function onRequestDelete({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id') || '';
    const orgId = data.auth.org.id;
    const n = await env.DB.prepare('SELECT author_id FROM notes WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!n) return json({ error: 'Note not found.' }, 404);
    if (data.auth.role !== 'owner' && n.author_id !== data.auth.user.id) return json({ error: 'Only the author, or an owner, can delete a note.' }, 403);
    await env.DB.prepare('DELETE FROM notes WHERE id = ? AND org_id = ?').bind(id, orgId).run();
    return json({ ok: true });
}
