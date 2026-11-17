import { allowAttempt, clientIp, getAuth, json } from '../../_lib/auth.js';
import { consumeToken, createToken } from '../../_lib/tokens.js';
import { appOrigin, emailConfigured, linkEmail, sendEmail } from '../../_lib/email.js';

// POST /api/auth/verify { token }            -> marks the email address as verified
// POST /api/auth/verify { resend: true }     -> (signed in) sends a new verification email
export async function onRequestPost({ request, env }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }

    if (b.resend) {
        const auth = await getAuth(request, env);
        if (!auth) return json({ error: 'Please sign in.' }, 401);
        if (auth.user.emailVerified) return json({ ok: true, alreadyVerified: true });
        if (!emailConfigured(env)) return json({ error: 'Email is not set up yet, so a verification email cannot be sent. Contact your administrator.' }, 503);
        if (!(await allowAttempt(env, `verify-resend:${auth.user.id}`, 3, 3600))) return json({ error: 'Too many requests. Try again in an hour.' }, 429);
        const token = await createToken(env, auth.user.id, 'verify');
        const url = `${appOrigin(request)}/?verify=${encodeURIComponent(token)}`;
        const { text, html } = linkEmail({
            heading: 'Confirm your email address', lines: ['Confirm this email address to finish setting up your PRVAIL account.'],
            buttonText: 'Confirm email', url, footer: 'If you did not create an account, you can ignore this email.',
        });
        const sent = await sendEmail(env, { to: auth.user.email, subject: 'Confirm your PRVAIL email address', text, html });
        return sent.sent ? json({ ok: true }) : json({ error: 'The email could not be sent. Try again later.' }, 502);
    }

    if (!(await allowAttempt(env, `verify-ip:${clientIp(request)}`, 30, 3600))) return json({ error: 'Too many attempts. Try again later.' }, 429);
    const userId = await consumeToken(env, b.token, 'verify');
    if (!userId) return json({ error: 'This confirmation link is invalid or has expired.' }, 400);
    await env.DB.prepare('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').bind(Math.floor(Date.now() / 1000), userId).run();
    return json({ ok: true });
}
