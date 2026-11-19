import { audit } from '../../_lib/audit.js';
import { hashPassword, createSession, sessionCookie, SESSION_DAYS, allowAttempt, clientIp, json } from '../../_lib/auth.js';
import { sha256 } from '../../_lib/intel.js';

const ADMIN_EMAIL = 'admin@prvail.local'; // reserved: ordinary sign-up refuses this domain
const GLOBAL_PER_HOUR = 120;

// POST /api/auth/admin { passcode }
// Quick access for the site owner. Disabled unless the ADMIN_PASSCODE secret is set.
// The session is remembered on the device for SESSION_DAYS days.
export async function onRequestPost({ request, env }) {
    if (!env.ADMIN_PASSCODE) return json({ error: 'Admin access is not enabled.' }, 404);

    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const passcode = String(b.passcode || '');
    if (!passcode || passcode.length > 100) return json({ error: 'Incorrect passcode.' }, 401);

    // Guessing is capped per network address (5 per 15 minutes) and, as a backstop, across the whole site. The site-wide cap is
    // generous on purpose: when it is hit, new devices cannot use the passcode for a while, so a low cap would let anyone lock
    // the owner out. Devices that already hold a session are not affected. A site-wide lockout is recorded in the audit log.
    if (!(await allowAttempt(env, `admin-ip:${clientIp(request)}`, 5, 900))) return json({ error: 'Too many attempts. Try again later.' }, 429);
    if (!(await allowAttempt(env, 'admin-global', GLOBAL_PER_HOUR, 3600))) {
        if (await allowAttempt(env, 'admin-global-noted', 1, 3600)) await audit(env, { orgId: 'system', action: 'admin.locked', detail: `more than ${GLOBAL_PER_HOUR} passcode attempts in an hour`, request });
        return json({ error: 'Too many attempts. Try again later.' }, 429);
    }

    // Compare hashes so the comparison does not depend on where the strings first differ.
    const [given, wanted] = await Promise.all([sha256(passcode), sha256(String(env.ADMIN_PASSCODE))]);
    let diff = 0;
    for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ wanted.charCodeAt(i);
    if (diff !== 0) {
        await audit(env, { orgId: 'system', action: 'admin.failed', request });
        return json({ error: 'Incorrect passcode.' }, 401);
    }

    // Find or create the admin account and its workspace. Its password is random and unknown, so it cannot sign in by email.
    let user = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(ADMIN_EMAIL).first();
    let org;
    if (!user) {
        const now = Math.floor(Date.now() / 1000);
        const userId = crypto.randomUUID(), orgId = crypto.randomUUID();
        const { hash, salt, version } = await hashPassword(crypto.randomUUID() + crypto.randomUUID(), null, env);
        await env.DB.batch([
            env.DB.prepare('INSERT INTO users (id, email, name, password_hash, salt, created_at, hash_version) VALUES (?,?,?,?,?,?,?)').bind(userId, ADMIN_EMAIL, 'Admin', hash, salt, now, version),
            env.DB.prepare('INSERT INTO orgs (id, name, created_at, plan) VALUES (?,?,?,?)').bind(orgId, 'Admin Workspace', now, 'business'),
            env.DB.prepare("INSERT INTO memberships (user_id, org_id, role) VALUES (?,?,'owner')").bind(userId, orgId),
        ]);
        user = { id: userId };
        org = { id: orgId, name: 'Admin Workspace' };
    } else {
        org = await env.DB.prepare('SELECT o.id, o.name FROM memberships m JOIN orgs o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.created_at LIMIT 1').bind(user.id).first();
    }

    const token = await createSession(env, user.id, org.id, request);
    await audit(env, { orgId: org.id, userId: user.id, actor: ADMIN_EMAIL, action: 'admin.login', request });
    return json({ ok: true, user: { email: ADMIN_EMAIL, name: 'Admin' }, org, role: 'owner' }, 200,
        { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}
