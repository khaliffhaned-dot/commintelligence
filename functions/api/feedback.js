import { json } from '../_lib/intel.js';
import { requireSiteAdmin } from '../_lib/roles.js';
import { allowAttempt } from '../_lib/auth.js';
import { body } from '../_lib/workflow.js';

// Beta feedback.
// POST /api/feedback { message, rating?, screen? }   any signed-in person; saved with their email and the screen they were on
// GET  /api/feedback                                  site admin only: the 300 most recent, across organisations
// 20 a day per person, so a stuck button cannot fill the table.
const clip = (v, n) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, n);

export async function onRequestPost({ request, env, data }) {
    const { b, error } = await body(request); if (error) return error;
    const message = clip(b.message, 2000);
    if (message.length < 3) return json({ error: 'Write a few words so we can act on it.' }, 400);
    let rating = null;
    if (b.rating !== undefined && b.rating !== null && b.rating !== '') { rating = Number(b.rating); if (!Number.isInteger(rating) || rating < 1 || rating > 5) return json({ error: 'Choose a rating from 1 to 5.' }, 400); }
    const u = data.auth.user;
    if (!(await allowAttempt(env, `fb:${u.id}`, 20, 86400))) return json({ error: 'That is plenty for today. Thank you.' }, 429);
    await env.DB.prepare('INSERT INTO feedback (id, org_id, user_id, email, screen, rating, message, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), data.auth.org.id, u.id, u.email || null, clip(b.screen, 80) || null, rating, message, Math.floor(Date.now() / 1000)).run();
    return json({ ok: true });
}

export async function onRequestGet({ env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const { results } = await env.DB.prepare('SELECT id, email, screen, rating, message, created_at AS createdAt FROM feedback ORDER BY created_at DESC LIMIT 300').all();
    return json({ feedback: results });
}
