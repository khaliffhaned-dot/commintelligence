import { allowAttempt, clientIp, validEmail, json } from '../../_lib/auth.js';
import { CONSENT_VERSION } from '../../_lib/consent.js';
import { verifyTurnstile } from '../../_lib/turnstile.js';

export const WAITLIST_ROLES = ['PR agency', 'In-house corporate affairs', 'Public sector or GLC', 'Consultant', 'Other'];

// POST /api/auth/waitlist { email, role, acceptTerms: true, turnstile? }
// Asks for early access. No account is made. The answer is the same whether or not the address was already on the list, so it cannot be used to find out who has asked.
export async function onRequestPost({ request, env }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    if (!(await allowAttempt(env, `waitlist:${clientIp(request)}`, 8, 3600))) return json({ error: 'Too many requests from this network. Try again later.' }, 429);

    // The same bot check as sign-up (off until the site key and secret are set).
    if (!(await verifyTurnstile(env, b.turnstile, clientIp(request), new URL(request.url).hostname))) return json({ error: 'The bot check did not pass. Reload the page and try again.' }, 400);

    const email = String(b.email || '').trim().toLowerCase();
    const role = String(b.role || '');
    if (!validEmail(email) || email.endsWith('@prvail.local')) return json({ error: 'Enter a valid work email address.' }, 400);
    if (!WAITLIST_ROLES.includes(role)) return json({ error: 'Choose the option that fits you best.' }, 400);
    if (b.acceptTerms !== true) return json({ error: 'Please agree to the Privacy Policy to continue.' }, 400);
    if (!(await allowAttempt(env, `waitlist-email:${email}`, 3, 86400))) return json({ ok: true });

    await env.DB.prepare('INSERT OR IGNORE INTO waitlist (id, email, role, consent_version, created_at) VALUES (?,?,?,?,?)')
        .bind(crypto.randomUUID(), email, role, CONSENT_VERSION, Math.floor(Date.now() / 1000)).run();
    return json({ ok: true });
}
