import { audit } from '../../_lib/audit.js';
import { allowAttempt, clientIp, createSession, hashPassword, passwordProblem, sessionCookie, SESSION_DAYS, json } from '../../_lib/auth.js';
import { sha256 } from '../../_lib/intel.js';
import { isReservedEmail } from '../../_lib/roles.js';

export const MAX_MEMBERS = 20; // per organisation

async function findInvite(env, token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
    const now = Math.floor(Date.now() / 1000);
    return env.DB.prepare(
        `SELECT i.id, i.org_id AS orgId, i.email, i.role, o.name AS orgName
         FROM invites i JOIN orgs o ON o.id = i.org_id
         WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?`,
    ).bind(await sha256(token), now).first().then((inv) => (inv && !isReservedEmail(inv.email) && inv.role !== 'owner' ? inv : null));
}

// GET  /api/auth/accept-invite?token=...   -> { email, orgName } so the page can show who is inviting
// POST /api/auth/accept-invite { token, name, password }   -> creates the account, joins the organisation, signs in
export async function onRequestGet({ request, env }) {
    if (!(await allowAttempt(env, `invite-look:${clientIp(request)}`, 60, 3600))) return json({ error: 'Too many attempts. Try again later.' }, 429);
    const invite = await findInvite(env, new URL(request.url).searchParams.get('token'));
    if (!invite) return json({ error: 'This invitation is invalid, expired or already used.' }, 404);
    return json({ email: invite.email, orgName: invite.orgName, role: invite.role }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    if (!(await allowAttempt(env, `invite-accept:${clientIp(request)}`, 10, 3600))) return json({ error: 'Too many attempts. Try again later.' }, 429);

    const invite = await findInvite(env, b.token);
    if (!invite) return json({ error: 'This invitation is invalid, expired or already used.' }, 404);
    const problem = passwordProblem(b.password);
    if (problem) return json({ error: problem }, 400);
    const name = String(b.name || '').trim().slice(0, 80);

    // One account belongs to one organisation for now, so an email that already has an account cannot join another.
    const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(invite.email).first();
    if (existing) return json({ error: 'An account already exists for this email. Multiple organisations per account are not supported yet.' }, 409);

    const members = await env.DB.prepare('SELECT COUNT(*) AS n FROM memberships WHERE org_id = ?').bind(invite.orgId).first();
    if (members.n >= MAX_MEMBERS) return json({ error: 'This organisation has reached its member limit.' }, 409);

    const now = Math.floor(Date.now() / 1000);
    const userId = crypto.randomUUID();
    const { hash, salt, version } = await hashPassword(b.password, null, env);
    // The invite link was sent to this address, so opening it counts as confirming the email.
    const claimed = await env.DB.prepare('UPDATE invites SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL').bind(now, invite.id).run();
    if (!claimed.meta || claimed.meta.changes !== 1) return json({ error: 'This invitation is invalid, expired or already used.' }, 404);
    await env.DB.batch([
        env.DB.prepare('INSERT INTO users (id, email, name, password_hash, salt, created_at, email_verified_at, hash_version) VALUES (?,?,?,?,?,?,?,?)').bind(userId, invite.email, name, hash, salt, now, now, version),
        env.DB.prepare('INSERT INTO memberships (user_id, org_id, role) VALUES (?,?,?)').bind(userId, invite.orgId, invite.role),
    ]);

    const token = await createSession(env, userId, invite.orgId, request);
    await audit(env, { orgId: invite.orgId, userId, actor: invite.email, action: 'team.joined', detail: 'role: ' + invite.role, request });
    return json({ ok: true, user: { email: invite.email, name }, org: { id: invite.orgId, name: invite.orgName }, role: invite.role }, 200,
        { 'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86400) });
}
