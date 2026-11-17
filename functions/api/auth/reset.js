import { audit } from '../../_lib/audit.js';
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

    const { hash, salt, version } = await hashPassword(b.password, null, env);
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ?, hash_version = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').bind(hash, salt, version, now, userId).run();
    await endUserSessions(env, userId);
    const who = await env.DB.prepare('SELECT u.email, m.org_id AS orgId FROM users u JOIN memberships m ON m.user_id = u.id WHERE u.id = ? LIMIT 1').bind(userId).first();
    if (who) await audit(env, { orgId: who.orgId, userId, actor: who.email, action: 'password.reset', detail: 'all sessions ended', request });
    return json({ ok: true, message: 'Password updated. Sign in with your new password.' });
}
