import { allowAttempt, clientIp, endUserSessions, hashPassword, passwordProblem, json } from '../../_lib/auth.js';
import { consumeToken } from '../../_lib/tokens.js';

// POST /api/auth/reset { token, password }
// Sets a new password, signs the user out everywhere, and marks the email as verified (the link proved they own it).
export async function onRequestPost({ request, env }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    if (!(await allowAttempt(env, `reset-ip:${clientIp(request)}`, 20, 3600))) return json({ error: 'Too many attempts. Try again later.' }, 429);

    const problem = passwordProblem(b.password);
    if (problem) return json({ error: problem }, 400);

    const userId = await consumeToken(env, b.token, 'reset');
    if (!userId) return json({ error: 'This reset link is invalid or has expired. Request a new one.' }, 400);

    const { hash, salt } = await hashPassword(b.password);
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').bind(hash, salt, now, userId).run();
    await endUserSessions(env, userId);
    return json({ ok: true, message: 'Password updated. Sign in with your new password.' });
}
