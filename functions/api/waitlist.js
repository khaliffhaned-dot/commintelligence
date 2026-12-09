import { json, sha256 } from '../_lib/intel.js';
import { requireSiteAdmin } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { emailConfigured, sendEmail, linkEmail, appOrigin } from '../_lib/email.js';
import { newTrialCode, TRIAL_DEFAULT_DAYS, MAX_UNUSED } from './trials.js';

// The early-access list, for the site admin only.
// GET    /api/waitlist          -> the 200 most recent requests
// POST   /api/waitlist { id } or { count } -> create a trial link and EMAIL it to the person, then mark them contacted
// PATCH  /api/waitlist?id=...   -> mark one as contacted
// DELETE /api/waitlist?id=...   -> remove one (for example when a person asks for their data to be deleted)
const MAX_INVITE_BATCH = 10;
const LINK_VALID_DAYS = 14;
export async function onRequestGet({ env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const { results } = await env.DB.prepare('SELECT id, email, role, consent_version AS consentVersion, created_at AS createdAt, contacted_at AS contactedAt FROM waitlist ORDER BY created_at DESC LIMIT 200').all();
    return json({ requests: results });
}

export async function onRequestPatch({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id') || '';
    const r = await env.DB.prepare('UPDATE waitlist SET contacted_at = ? WHERE id = ?').bind(Math.floor(Date.now() / 1000), id).run();
    return r.meta && r.meta.changes === 1 ? json({ ok: true }) : json({ error: 'No such request.' }, 404);
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id') || '';
    const r = await env.DB.prepare('DELETE FROM waitlist WHERE id = ?').bind(id).run();
    return r.meta && r.meta.changes === 1 ? json({ ok: true }) : json({ error: 'No such request.' }, 404);
}

// The invite blast: one person, or the next few still waiting. Each gets a personal trial link by email, and is marked
// contacted only if the mail actually went. A link whose email failed is deleted again, so no orphan unused link is left.
export async function onRequestPost({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    if (!emailConfigured(env)) return json({ error: 'Outbound email is not configured. Deploy mail-relay/ and set MAIL_RELAY_URL, MAIL_RELAY_SECRET and EMAIL_FROM first.' }, 503);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const now = Math.floor(Date.now() / 1000);
    let targets;
    if (b.id) {
        const r = await env.DB.prepare('SELECT id, email FROM waitlist WHERE id = ?').bind(String(b.id)).first();
        if (!r) return json({ error: 'No such request.' }, 404);
        targets = [r];
    } else {
        const count = Math.round(Number(b.count ?? MAX_INVITE_BATCH));
        if (!(count >= 1 && count <= MAX_INVITE_BATCH)) return json({ error: `Invite between 1 and ${MAX_INVITE_BATCH} people at a time.` }, 400);
        targets = (await env.DB.prepare('SELECT id, email FROM waitlist WHERE contacted_at IS NULL ORDER BY created_at ASC LIMIT ?').bind(count).all()).results;
    }
    if (!targets.length) return json({ error: 'Nobody is waiting to be invited.' }, 404);
    const unused = await env.DB.prepare('SELECT COUNT(*) AS n FROM trial_invites WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > ?').bind(now).first();
    if (unused.n + targets.length > MAX_UNUSED) return json({ error: `At most ${MAX_UNUSED} unused trial links at once. Cancel some first.` }, 409);

    const origin = appOrigin(request);
    const sent = [], failed = [];
    for (const t of targets) {
        const raw = newTrialCode();
        const inviteId = crypto.randomUUID();
        await env.DB.prepare('INSERT INTO trial_invites (id, token_hash, label, days, created_at, expires_at) VALUES (?,?,?,?,?,?)')
            .bind(inviteId, await sha256(raw), String(t.email).slice(0, 80), TRIAL_DEFAULT_DAYS, now, now + LINK_VALID_DAYS * 86400).run();
        const link = `${origin}/?trial=${encodeURIComponent(raw)}`;
        const msg = linkEmail({
            heading: 'Your PRVAiL early-access trial',
            lines: [
                'Thank you for asking for early access to PRVAiL, the communications intelligence platform for Malaysia.',
                `Open the link below to create your account. A ${TRIAL_DEFAULT_DAYS}-day trial starts then; the link itself is personal and expires in ${LINK_VALID_DAYS} days.`,
                'Add one client website and its coverage begins to populate within minutes. Use it on a live client for a week and tell us what is useful and what is not.',
            ],
            buttonText: 'Start your trial',
            url: link,
            footer: 'AI results can be wrong; check the source before you act or publish. You asked to be contacted about early access; reply to this address to be removed.',
        });
        const res = await sendEmail(env, { to: t.email, subject: 'Your PRVAiL early-access invitation', ...msg });
        if (res.sent) {
            await env.DB.prepare('UPDATE waitlist SET contacted_at = ? WHERE id = ?').bind(now, t.id).run();
            sent.push(t.email);
        } else {
            await env.DB.prepare('DELETE FROM trial_invites WHERE id = ? AND used_at IS NULL').bind(inviteId).run();
            failed.push({ email: t.email, reason: res.reason });
        }
    }
    await auditAs(env, data, request, 'waitlist.invited', null, `${sent.length} sent, ${failed.length} failed`);
    return json({ ok: true, sent, failed });
}
