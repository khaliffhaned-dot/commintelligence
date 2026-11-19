import { audit } from '../../_lib/audit.js';
import { createSession, sessionCookie, SESSION_DAYS, clientIp, json } from '../../_lib/auth.js';
import { peekToken, consumeToken } from '../../_lib/tokens.js';
import { checkSecondFactor } from '../../_lib/mfa.js';

async function recentFailures(env, key) {
    const since = Math.floor(Date.now() / 1000) - 900;
    return (await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_attempts WHERE key = ? AND ts > ?').bind(key, since).first()).n;
}

// POST /api/auth/mfa { mfaToken, code }
// Second step of sign-in. The token comes from /api/auth/login (valid 5 minutes, single use) and proves the password was already right.
// `code` is the 6-digit code from the authenticator app, or a one-time recovery code.
export async function onRequestPost({ request, env }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const userId = await peekToken(env, b.mfaToken, 'mfa');
    if (!userId) return json({ error: 'That sign-in has expired. Start again.', code: 'mfa_expired' }, 401);

    // A 6-digit code is guessable, so attempts are capped per person and per network address.
    // Only FAILED codes count, so a person who signs in often is never locked out by their own successes.
    const userKey = `mfa-fail-user:${userId}`, ipKey = `mfa-fail-ip:${clientIp(request)}`;
    if ((await recentFailures(env, userKey)) >= 5 || (await recentFailures(env, ipKey)) >= 20) {
        return json({ error: 'Too many attempts. Wait 15 minutes and sign in again.' }, 429);
    }
    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
    const factor = await checkSecondFactor(env, user, b.code);
    const membership = user && await env.DB.prepare(
        `SELECT o.id, o.name, m.role FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.created_at LIMIT 1`).bind(userId).first();
    if (!factor.ok || !membership) {
        await env.DB.batch([env.DB.prepare('INSERT INTO auth_attempts (key, ts) VALUES (?, ?)').bind(userKey, Math.floor(Date.now() / 1000)), env.DB.prepare('INSERT INTO auth_attempts (key, ts) VALUES (?, ?)').bind(ipKey, Math.floor(Date.now() / 1000))]);
        if (membership) await audit(env, { orgId: membership.id, userId, actor: user.email, action: 'mfa.failed', request });
        return json({ error: 'That code is not right.' }, 401);
    }
    if (!(await consumeToken(env, b.mfaToken, 'mfa'))) return json({ error: 'That sign-in has expired. Start again.', code: 'mfa_expired' }, 401);

    const token = await createSession(env, userId, membership.id, request);
    await audit(env, { orgId: membership.id, userId, actor: user.email, action: factor.method === 'recovery' ? 'login.success.recovery' : 'login.success', request });
    return json({ ok: true, user: { email: user.email, name: user.name }, org: { id: membership.id, name: membership.name }, role: membership.role, usedRecoveryCode: factor.method === 'recovery' }, 200,
        { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}
