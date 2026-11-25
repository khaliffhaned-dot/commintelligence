import { audit } from '../../_lib/audit.js';
import { createSession, sessionCookie, SESSION_DAYS, allowAttempt, clientIp, validEmail, json } from '../../_lib/auth.js';
import { createToken, consumeToken } from '../../_lib/tokens.js';
import { appOrigin, emailConfigured, linkEmail, sendEmail } from '../../_lib/email.js';
import { isReservedEmail } from '../../_lib/roles.js';

// Sign in with an emailed link, instead of a password. For accounts that already exist: it never creates one.
//
// POST /api/auth/magic { email }  -> sends a link. It answers the same way whether or not an account exists, so it cannot be used to find out who has one.
// POST /api/auth/magic { token }  -> redeems the link and signs the person in. This is called by the page's own script, not by opening the link, so an email
//                                    scanner that merely fetches the address cannot use the link up. The token works once and expires after 15 minutes.
// An account with two-step sign-in still has to give its authenticator code: the answer is the same mfaToken as the password route.
export async function onRequestPost({ request, env }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    if (typeof b.token === 'string') return redeem({ request, env, token: b.token });
    return send({ request, env, email: String(b.email || '').trim().toLowerCase() });
}

async function send({ request, env, email }) {
    const generic = { ok: true, message: 'If an account exists for that email, a sign-in link is on its way. It works once and expires in 15 minutes.' };
    if (!validEmail(email)) return json(generic);
    if (!(await allowAttempt(env, `magic-ip:${clientIp(request)}`, 10, 3600)) || !(await allowAttempt(env, `magic-email:${email}`, 5, 3600))) {
        return json({ error: 'Too many requests. Try again in an hour.' }, 429);
    }
    if (!emailConfigured(env)) return json({ error: 'Email sign-in is not available on this site yet.', code: 'email_off' }, 503);

    const user = isReservedEmail(email) ? null : await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (user) {
        const token = await createToken(env, user.id, 'magic');
        const { text, html } = linkEmail({
            heading: 'Sign in to PRVAIL',
            lines: ['Use this link to sign in. It works once and expires in 15 minutes.'],
            buttonText: 'Sign in', url: `${appOrigin(request)}/?magic=${encodeURIComponent(token)}`,
            footer: 'If you did not ask for this, you can ignore this email. Nobody can sign in without the link.',
        });
        await sendEmail(env, { to: email, subject: 'Your PRVAIL sign-in link', text, html });
    }
    return json(generic);
}

async function redeem({ request, env, token }) {
    if (!(await allowAttempt(env, `magic-redeem-ip:${clientIp(request)}`, 30, 3600))) return json({ error: 'Too many attempts. Try again later.' }, 429);
    const userId = await consumeToken(env, token, 'magic');
    if (!userId) return json({ error: 'That sign-in link is invalid, already used or has expired. Request a new one.', code: 'link_invalid' }, 400);

    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
    const membership = user && await env.DB.prepare(
        `SELECT o.id, o.name, m.role FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.created_at LIMIT 1`).bind(userId).first();
    if (!user || !membership) return json({ error: 'This account has no organisation.' }, 403);

    // The link reached their inbox, so an address still waiting to be confirmed is confirmed now.
    if (!user.email_verified_at) await env.DB.prepare('UPDATE users SET email_verified_at = ? WHERE id = ? AND email_verified_at IS NULL').bind(Math.floor(Date.now() / 1000), user.id).run();

    if (user.totp_enabled_at) {
        return json({ ok: false, mfaRequired: true, mfaToken: await createToken(env, user.id, 'mfa') });
    }
    const session = await createSession(env, user.id, membership.id, request);
    await audit(env, { orgId: membership.id, userId: user.id, actor: user.email, action: 'login.success.link', request });
    return json({ ok: true, user: { email: user.email, name: user.name }, org: { id: membership.id, name: membership.name }, role: membership.role }, 200,
        { 'Set-Cookie': sessionCookie(session, SESSION_DAYS * 86400) });
}
