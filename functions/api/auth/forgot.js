import { allowAttempt, clientIp, validEmail, json } from '../../_lib/auth.js';
import { createToken } from '../../_lib/tokens.js';
import { appOrigin, emailConfigured, linkEmail, sendEmail } from '../../_lib/email.js';

// POST /api/auth/forgot { email }
// Always answers the same way, so the response never reveals whether an account exists. When email sending is not
// configured nothing is sent: the organisation owner can create a reset link for a member (see /api/team).
export async function onRequestPost({ request, env }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const email = String(b.email || '').trim().toLowerCase();
    const generic = { ok: true, emailEnabled: emailConfigured(env), message: 'If an account exists for that email and email is set up, a reset link has been sent. Links expire after one hour.' };
    if (!validEmail(email)) return json(generic);

    if (!(await allowAttempt(env, `forgot-ip:${clientIp(request)}`, 10, 3600)) || !(await allowAttempt(env, `forgot-email:${email}`, 3, 3600))) {
        return json({ error: 'Too many reset requests. Try again in an hour.' }, 429);
    }
    if (!emailConfigured(env)) return json(generic);

    const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (user) {
        const token = await createToken(env, user.id, 'reset');
        const url = `${appOrigin(request)}/?reset=${encodeURIComponent(token)}`;
        const { text, html } = linkEmail({
            heading: 'Reset your password',
            lines: ['We received a request to reset the password for your PRVAIL account.', 'This link works once and expires in one hour.'],
            buttonText: 'Choose a new password', url,
            footer: 'If you did not ask for this, you can ignore this email. Your password has not changed.',
        });
        await sendEmail(env, { to: email, subject: 'Reset your PRVAIL password', text, html });
    }
    return json(generic);
}
