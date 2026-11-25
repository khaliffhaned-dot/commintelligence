import { json, sha256 } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { requireOwner } from '../_lib/roles.js';
import { isTenantKey } from '../_lib/tenant.js';
import { MAX_ACTIVE_SHARES, SHARE_DAYS } from '../_lib/reportshare.js';

// Client report links (owner only). Only an approved saved report can be shared; the client sees that frozen copy, never live data.
// GET    /api/report-shares                       -> { shares }
// POST   /api/report-shares   { key, title?, days? } -> { url }  (the link is shown once; only its hash is kept)
// DELETE /api/report-shares?id=...                -> revokes the link
const tokenOf = () => { const b = crypto.getRandomValues(new Uint8Array(24)); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };

export async function onRequestGet({ env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const { results } = await env.DB.prepare(
        'SELECT id, snapshot_key AS snapshotKey, title, expires_at AS expiresAt, revoked_at AS revokedAt, views, last_viewed_at AS lastViewedAt, created_at AS createdAt FROM report_shares WHERE org_id = ? ORDER BY created_at DESC LIMIT 200',
    ).bind(data.auth.org.id).all();
    return json({ shares: results }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id, key = String(b.key || '');
    if (!key || !isTenantKey(data, key)) return json({ error: 'Saved report not found.' }, 404);
    const approved = await env.DB.prepare('SELECT 1 AS ok FROM snapshot_approvals WHERE org_id = ? AND snapshot_key = ?').bind(orgId, key).first();
    if (!approved) return json({ error: 'Approve this saved report before sharing it.' }, 409);
    const now = Math.floor(Date.now() / 1000);
    const active = await env.DB.prepare('SELECT COUNT(*) AS n FROM report_shares WHERE org_id = ? AND revoked_at IS NULL AND expires_at > ?').bind(orgId, now).first();
    if (active.n >= MAX_ACTIVE_SHARES) return json({ error: `Up to ${MAX_ACTIVE_SHARES} live links. Revoke old ones first.` }, 409);
    const days = Math.min(Math.max(parseInt(b.days, 10) || SHARE_DAYS.default, SHARE_DAYS.min), SHARE_DAYS.max);
    const title = String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Communications report';
    const token = tokenOf(), id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO report_shares (id, org_id, snapshot_key, title, token_hash, expires_at, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(id, orgId, key, title, await sha256(token), now + days * 86400, data.auth.user.id, now).run();
    await auditAs(env, data, request, 'report.shared', title, `${days} days`);
    return json({ ok: true, id, url: `${new URL(request.url).origin}/r/${token}`, expiresAt: now + days * 86400 });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id') || '';
    const orgId = data.auth.org.id;
    const row = await env.DB.prepare('SELECT title FROM report_shares WHERE id = ? AND org_id = ? AND revoked_at IS NULL').bind(id, orgId).first();
    if (!row) return json({ error: 'Link not found.' }, 404);
    await env.DB.prepare('UPDATE report_shares SET revoked_at = ? WHERE id = ? AND org_id = ?').bind(Math.floor(Date.now() / 1000), id, orgId).run();
    await auditAs(env, data, request, 'report.share_revoked', String(row.title), null);
    return json({ ok: true });
}
