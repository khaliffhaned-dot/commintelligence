import { json, sha256 } from '../_lib/intel.js';
import { newToken } from '../_lib/auth.js';
import { appOrigin } from '../_lib/email.js';
import { requireSiteAdmin } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';

export const TRIAL_DEFAULT_DAYS = 7; // a full week: enough to see a week of coverage, an Executive Briefing and a pitch follow-up
const LINK_VALID_DAYS = 14;
const MAX_BATCH = 20;
const MAX_UNUSED = 50;

// Trial access, run by the site admin (the account reached with the admin passcode).
// GET    /api/trials                        -> every trial link and the trial organisations it created
// POST   /api/trials { count, days, label } -> create trial links (shown once; only a hash is kept)
// PATCH  /api/trials?orgId=... { extendDays } or { activate: true } -> extend a trial, or turn it into a permanent account
// DELETE /api/trials?inviteId=...           -> cancel a link that has not been used
export async function onRequestGet({ env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const now = Math.floor(Date.now() / 1000);
    const { results } = await env.DB.prepare(
        `SELECT t.id, t.label, t.days, t.created_at AS createdAt, t.expires_at AS linkExpiresAt, t.used_at AS usedAt, t.revoked_at AS revokedAt,
                o.id AS orgId, o.name AS orgName, o.trial_ends_at AS endsAt,
                (SELECT u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = o.id AND m.role = 'owner' ORDER BY u.created_at LIMIT 1) AS ownerEmail
         FROM trial_invites t LEFT JOIN orgs o ON o.id = t.org_id ORDER BY t.created_at DESC LIMIT 200`,
    ).all();
    const trials = results.map((t) => ({
        id: t.id, label: t.label, days: t.days, createdAt: t.createdAt,
        status: t.revokedAt ? 'cancelled' : t.usedAt ? (t.endsAt === null ? 'activated' : t.endsAt <= now ? 'ended' : 'active') : t.linkExpiresAt <= now ? 'link expired' : 'unused',
        linkExpiresAt: t.linkExpiresAt, usedAt: t.usedAt, orgId: t.orgId, orgName: t.orgName, ownerEmail: t.ownerEmail, endsAt: t.endsAt,
    }));
    return json({ trials, defaultDays: TRIAL_DEFAULT_DAYS }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const count = Math.round(Number(b.count ?? 1)), days = Math.round(Number(b.days ?? TRIAL_DEFAULT_DAYS));
    if (!(count >= 1 && count <= MAX_BATCH)) return json({ error: `Create between 1 and ${MAX_BATCH} links at a time.` }, 400);
    if (!(days >= 1 && days <= 30)) return json({ error: 'A trial lasts 1 to 30 days.' }, 400);
    const label = String(b.label || '').trim().slice(0, 80);
    const now = Math.floor(Date.now() / 1000);
    const unused = await env.DB.prepare('SELECT COUNT(*) AS n FROM trial_invites WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > ?').bind(now).first();
    if (unused.n + count > MAX_UNUSED) return json({ error: `At most ${MAX_UNUSED} unused trial links at once. Cancel some first.` }, 409);

    const origin = appOrigin(request), links = [];
    const stmt = env.DB.prepare('INSERT INTO trial_invites (id, token_hash, label, days, created_at, expires_at) VALUES (?,?,?,?,?,?)');
    const batch = [];
    for (let i = 0; i < count; i++) {
        const raw = newToken();
        batch.push(stmt.bind(crypto.randomUUID(), await sha256(raw), label ? (count > 1 ? `${label} ${i + 1}` : label) : null, days, now, now + LINK_VALID_DAYS * 86400));
        links.push({ label: label ? (count > 1 ? `${label} ${i + 1}` : label) : `Trial ${i + 1}`, link: `${origin}/?trial=${encodeURIComponent(raw)}` });
    }
    await env.DB.batch(batch);
    await auditAs(env, data, request, 'trial.created', label || null, `${count} link${count === 1 ? '' : 's'}, ${days} days`);
    return json({ ok: true, links, days, linkValidDays: LINK_VALID_DAYS });
}

export async function onRequestPatch({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const orgId = new URL(request.url).searchParams.get('orgId');
    if (!orgId) return json({ error: 'Missing orgId.' }, 400);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const org = await env.DB.prepare('SELECT id, name, trial_ends_at AS endsAt FROM orgs WHERE id = ?').bind(orgId).first();
    if (!org || org.endsAt === null) return json({ error: 'Not found, or not a trial.' }, 404);
    const now = Math.floor(Date.now() / 1000);
    if (b.activate === true) {
        await env.DB.prepare('UPDATE orgs SET trial_ends_at = NULL WHERE id = ?').bind(orgId).run();
        await auditAs(env, data, request, 'trial.activated', org.name);
        return json({ ok: true, activated: true });
    }
    const extend = Math.round(Number(b.extendDays));
    if (!(extend >= 1 && extend <= 90)) return json({ error: 'Extend by 1 to 90 days, or activate the account.' }, 400);
    const endsAt = Math.max(now, org.endsAt) + extend * 86400;
    await env.DB.prepare('UPDATE orgs SET trial_ends_at = ? WHERE id = ?').bind(endsAt, orgId).run();
    await auditAs(env, data, request, 'trial.extended', org.name, `+${extend} days`);
    return json({ ok: true, endsAt });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('inviteId');
    if (!id) return json({ error: 'Missing inviteId.' }, 400);
    const res = await env.DB.prepare('UPDATE trial_invites SET revoked_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL').bind(Math.floor(Date.now() / 1000), id).run();
    if (!res.meta || !res.meta.changes) return json({ error: 'Not found, or already used.' }, 404);
    await auditAs(env, data, request, 'trial.link_cancelled', null);
    return json({ ok: true });
}
