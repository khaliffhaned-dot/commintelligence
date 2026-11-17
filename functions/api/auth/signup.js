import { audit } from '../../_lib/audit.js';
import { hashPassword, createSession, sessionCookie, SESSION_DAYS, allowAttempt, clientIp, validEmail, pruneExpired, json } from '../../_lib/auth.js';
import { createToken } from '../../_lib/tokens.js';
import { appOrigin, emailConfigured, linkEmail, sendEmail } from '../../_lib/email.js';

// POST /api/auth/signup { email, password, name, orgName, code? }
// Creates a user, a new organisation they own, and signs them in.
export async function onRequestPost({ request, env }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }

    if (env.SIGNUP_CODE && b.code !== env.SIGNUP_CODE) return json({ error: 'A valid invite code is required to sign up.' }, 403);
    if (!(await allowAttempt(env, `signup:${clientIp(request)}`, 5, 3600))) {
        return json({ error: 'Too many sign-ups from this network. Try again later.' }, 429);
    }

    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    const name = String(b.name || '').trim().slice(0, 80);
    const orgName = String(b.orgName || '').trim().slice(0, 80);
    if (!validEmail(email)) return json({ error: 'Enter a valid email address.' }, 400);
    if (email.endsWith('@prvail.local')) return json({ error: 'That email domain is reserved.' }, 400);
    if (password.length < 10) return json({ error: 'Password must be at least 10 characters.' }, 400);
    if (password.length > 200) return json({ error: 'Password is too long.' }, 400);
    if (orgName.length < 2) return json({ error: 'Enter your organisation name.' }, 400);

    const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existing) return json({ error: 'An account with this email already exists. Try signing in.' }, 409);

    const now = Math.floor(Date.now() / 1000);
    const userId = crypto.randomUUID(), orgId = crypto.randomUUID();
    const { hash, salt, version } = await hashPassword(password, null, env);
    // With email set up, the address must be confirmed before cost-bearing features work. Without it there is no way to
    // confirm, so the account starts verified rather than being locked out.
    const mustVerify = emailConfigured(env);
    await env.DB.batch([
        env.DB.prepare('INSERT INTO users (id, email, name, password_hash, salt, created_at, email_verified_at, hash_version) VALUES (?,?,?,?,?,?,?,?)').bind(userId, email, name, hash, salt, now, mustVerify ? null : now, version),
        env.DB.prepare('INSERT INTO orgs (id, name, created_at) VALUES (?,?,?)').bind(orgId, orgName, now),
        env.DB.prepare("INSERT INTO memberships (user_id, org_id, role) VALUES (?,?,'owner')").bind(userId, orgId),
    ]);

    if (mustVerify) {
        const verifyToken = await createToken(env, userId, 'verify');
        const url = `${appOrigin(request)}/?verify=${encodeURIComponent(verifyToken)}`;
        const { text, html } = linkEmail({
            heading: 'Confirm your email address', lines: ['Welcome to PRVAIL. Confirm this email address to finish setting up your account.'],
            buttonText: 'Confirm email', url, footer: 'If you did not create an account, you can ignore this email.',
        });
        await sendEmail(env, { to: email, subject: 'Confirm your PRVAIL email address', text, html });
    }

    const token = await createSession(env, userId, orgId, request);
    await audit(env, { orgId, userId, actor: email, action: 'account.created', request });
    await pruneExpired(env);
    return json({ ok: true, user: { email, name, emailVerified: !mustVerify }, org: { id: orgId, name: orgName }, role: 'owner' }, 200,
        { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}
