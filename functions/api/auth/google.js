import { audit } from '../../_lib/audit.js';
import { createToken } from '../../_lib/tokens.js';
import { createSession, sessionCookie, SESSION_DAYS, allowAttempt, clientIp, json } from '../../_lib/auth.js';
import { sha256 } from '../../_lib/intel.js';
import { GoogleError, googleConfigured, verifyGoogleIdToken } from '../../_lib/google.js';

// POST /api/auth/google { credential }
// Sign in with Google, for an account that already exists. The browser sends the ID token Google gave it; the server checks it (see _lib/google.js).
// It does not create accounts: signing up is by invitation or trial link, and Google must not be a way around that.
// An account with two-step sign-in still has to give its code: this answers with the same mfaToken as the password route.
export async function onRequestPost({ request, env }) {
    if (!googleConfigured(env)) return json({ error: 'Google sign-in is not set up.', code: 'not_configured' }, 503);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const credential = typeof b.credential === 'string' ? b.credential : '';
    if (credential.length < 100 || credential.length > 4000) return json({ error: 'Google could not confirm your sign-in. Try again.' }, 401);

    if (!(await allowAttempt(env, `google-ip:${clientIp(request)}`, 20, 900))) return json({ error: 'Too many attempts. Wait 15 minutes and try again.' }, 429);

    let who;
    try { who = await verifyGoogleIdToken(env, credential); }
    catch (e) {
        if (!(e instanceof GoogleError)) console.error('google sign-in failed', e && e.message);
        return json({ error: 'Google could not confirm your sign-in. Try again.' }, 401);
    }

    // A token works once: a copy taken from the browser cannot be replayed within its hour of life.
    if (env.CACHE) {
        const key = 'gid:' + (await sha256(credential));
        try {
            if (await env.CACHE.get(key)) return json({ error: 'That sign-in was already used. Try again.' }, 401);
            await env.CACHE.put(key, '1', { expirationTtl: 3600 });
        } catch { /* without the cache the check is skipped, the token checks above still apply */ }
    }

    const user = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(who.email).first();
    if (!user) {
        return json({ error: 'There is no PRVAIL account for that Google address. Accounts are by invitation: use your invitation or trial link.', code: 'no_account' }, 403);
    }
    const membership = await env.DB.prepare(
        `SELECT o.id, o.name, m.role FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.created_at LIMIT 1`).bind(user.id).first();
    if (!membership) return json({ error: 'This account has no organisation.' }, 403);

    // Google has confirmed the address, so an account still waiting for email confirmation is confirmed now.
    if (!user.email_verified_at) await env.DB.prepare('UPDATE users SET email_verified_at = ? WHERE id = ? AND email_verified_at IS NULL').bind(Math.floor(Date.now() / 1000), user.id).run();

    if (user.totp_enabled_at) {
        return json({ ok: false, mfaRequired: true, mfaToken: await createToken(env, user.id, 'mfa') });
    }

    const token = await createSession(env, user.id, membership.id, request);
    await audit(env, { orgId: membership.id, userId: user.id, actor: user.email, action: 'login.success.google', request });
    return json({ ok: true, user: { email: user.email, name: user.name }, org: { id: membership.id, name: membership.name }, role: membership.role }, 200,
        { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}
