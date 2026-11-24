import { allowAttempt, endUserSessions, validEmail, json } from '../_lib/auth.js';
import { createToken } from '../_lib/tokens.js';
import { newToken } from '../_lib/auth.js';
import { sha256 } from '../_lib/intel.js';
import { appOrigin, emailConfigured, linkEmail, sendEmail } from '../_lib/email.js';
import { requireOwner, isReservedEmail } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { MAX_MEMBERS } from './auth/accept-invite.js';

const INVITE_DAYS = 7;
const MAX_PENDING_INVITES = 50;
const INVITE_ROLES = ['member', 'viewer'];
const ROLES = ['owner', 'member', 'viewer']; // viewer is read-only (enforced centrally in api/_middleware.js)

// GET    /api/team                                  -> members (everyone) and pending invites (owners)
// POST   /api/team       { email, role }            -> owner: invite someone; returns the invite link
// POST   /api/team       { resetFor: userId }       -> owner: one-time password reset link for a member
// DELETE /api/team?userId=...                       -> owner: remove a member
// DELETE /api/team?inviteId=...                     -> owner: cancel an invitation
export async function onRequestGet({ env, data }) {
    const orgId = data.auth.org.id;
    const { results: members } = await env.DB.prepare(
        `SELECT u.id, u.name, u.email, m.role, u.email_verified_at IS NOT NULL AS verified
         FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY m.role DESC, u.name COLLATE NOCASE`,
    ).bind(orgId).all();
    let invites = [];
    if (data.auth.role === 'owner') {
        const now = Math.floor(Date.now() / 1000);
        invites = (await env.DB.prepare(
            'SELECT id, email, role, created_at AS createdAt, expires_at AS expiresAt FROM invites WHERE org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC',
        ).bind(orgId, now).all()).results;
    }
    return json({ members: members.map((m) => ({ ...m, verified: !!m.verified, isYou: m.id === data.auth.user.id })), invites, canManage: data.auth.role === 'owner', emailEnabled: emailConfigured(env), maxMembers: MAX_MEMBERS },
        200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;

    // A one-time reset link for a member, to hand over when email is not set up (or the person cannot receive it).
    if (b.resetFor) {
        const member = await env.DB.prepare('SELECT u.id, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND u.id = ?').bind(orgId, String(b.resetFor)).first();
        if (!member) return json({ error: 'Not found.' }, 404);
        if (member.id === data.auth.user.id) return json({ error: 'Change your own password from the sign-in screen with "Forgot password".' }, 400);
        const token = await createToken(env, member.id, 'reset');
        await auditAs(env, data, request, 'team.reset_link', member.email);
        return json({ ok: true, link: `${appOrigin(request)}/?reset=${encodeURIComponent(token)}`, expiresInMinutes: 60 });
    }

    const email = String(b.email || '').trim().toLowerCase();
    const role = b.role || 'member';
    if (!validEmail(email)) return json({ error: 'Enter a valid email address.' }, 400);
    // An invitation is for one named person and can only make them a member or viewer, so people who are invited can never invite others.
    // Owners are promoted afterwards by an existing owner (PATCH).
    if (!INVITE_ROLES.includes(role)) return json({ error: 'An invitation can make someone a member or viewer. Promote them to owner after they join.' }, 400);
    if (isReservedEmail(email)) return json({ error: 'That email domain is reserved.' }, 400);
    if (!(await allowAttempt(env, `invite-send:${orgId}`, 30, 3600))) return json({ error: 'Too many invitations. Try again later.' }, 429);

    const existingUser = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
    if (existingUser) return json({ error: 'That email already has an account. Multiple organisations per account are not supported yet.' }, 409);
    const members = await env.DB.prepare('SELECT COUNT(*) AS n FROM memberships WHERE org_id = ?').bind(orgId).first();
    if (members.n >= MAX_MEMBERS) return json({ error: `This organisation is limited to ${MAX_MEMBERS} members.` }, 409);
    const now = Math.floor(Date.now() / 1000);
    const pending = await env.DB.prepare('SELECT COUNT(*) AS n FROM invites WHERE org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?').bind(orgId, now).first();
    if (pending.n >= MAX_PENDING_INVITES) return json({ error: 'Too many pending invitations. Cancel some first.' }, 409);
    // Replace an earlier pending invitation to the same address.
    await env.DB.prepare('UPDATE invites SET revoked_at = ? WHERE org_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL').bind(now, orgId, email).run();

    const raw = newToken();
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO invites (id, org_id, email, role, token_hash, invited_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(id, orgId, email, role, await sha256(raw), data.auth.user.id, now, now + INVITE_DAYS * 86400).run();
    const link = `${appOrigin(request)}/?invite=${encodeURIComponent(raw)}`;
    await auditAs(env, data, request, 'team.invite', email, `role: ${role}`);

    const { text, html } = linkEmail({
        heading: `Join ${data.auth.org.name} on PRVAIL`,
        lines: [`${data.auth.user.name || data.auth.user.email} invited you to join ${data.auth.org.name}.`, `This invitation expires in ${INVITE_DAYS} days.`],
        buttonText: 'Accept invitation', url: link, footer: 'If you were not expecting this, you can ignore this email.',
    });
    const sent = await sendEmail(env, { to: email, subject: `You're invited to ${data.auth.org.name} on PRVAIL`, text, html });
    return json({ ok: true, id, emailed: sent.sent, link, expiresInDays: INVITE_DAYS });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    const inviteId = u.searchParams.get('inviteId');
    const userId = u.searchParams.get('userId');

    if (inviteId) {
        const res = await env.DB.prepare('UPDATE invites SET revoked_at = ? WHERE id = ? AND org_id = ? AND accepted_at IS NULL AND revoked_at IS NULL').bind(Math.floor(Date.now() / 1000), inviteId, orgId).run();
        if (!res.meta || !res.meta.changes) return json({ error: 'Not found.' }, 404);
        await auditAs(env, data, request, 'team.invite_cancelled', null);
        return json({ ok: true });
    }
    if (!userId) return json({ error: 'Missing userId or inviteId.' }, 400);

    const target = await env.DB.prepare('SELECT m.role, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.user_id = ?').bind(orgId, userId).first();
    if (!target) return json({ error: 'Not found.' }, 404);
    if (target.role === 'owner') {
        const owners = await env.DB.prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'owner'").bind(orgId).first();
        if (owners.n <= 1) return json({ error: 'An organisation needs at least one owner.' }, 400);
    }
    await env.DB.batch([
        env.DB.prepare('DELETE FROM memberships WHERE org_id = ? AND user_id = ?').bind(orgId, userId),
        env.DB.prepare('DELETE FROM client_access WHERE org_id = ? AND user_id = ?').bind(orgId, userId),
    ]);
    await endUserSessions(env, userId, orgId);
    await auditAs(env, data, request, 'team.remove', target.email, `role: ${target.role}`);
    return json({ ok: true });
}

// PATCH /api/team { userId, role }   -> owner only: change a member's role (owner, member or viewer).
// The organisation must always keep at least one owner. The change applies on the person's next request (roles are read per request,
// not stored in the session), and is written to the audit log.
export async function onRequestPatch({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const role = String(b.role || '');
    if (!ROLES.includes(role)) return json({ error: 'Role must be owner, member or viewer.' }, 400);
    const target = await env.DB.prepare('SELECT m.role, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.user_id = ?').bind(orgId, String(b.userId || '')).first();
    if (!target) return json({ error: 'Not found.' }, 404);
    if (target.role === role) return json({ ok: true, unchanged: true });
    if (target.role === 'owner') {
        const owners = await env.DB.prepare("SELECT COUNT(*) AS n FROM memberships WHERE org_id = ? AND role = 'owner'").bind(orgId).first();
        if (owners.n <= 1) return json({ error: 'An organisation needs at least one owner. Make someone else an owner first.' }, 400);
    }
    await env.DB.prepare('UPDATE memberships SET role = ? WHERE org_id = ? AND user_id = ?').bind(role, orgId, String(b.userId)).run();
    await auditAs(env, data, request, 'team.role', target.email, `${target.role} -> ${role}`);
    return json({ ok: true });
}
