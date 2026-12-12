import { json, sha256 } from '../_lib/intel.js';
import { encryptSecret, decryptSecret, mfaConfigured } from '../_lib/totp.js';
import { auditAs } from '../_lib/audit.js';
import { requireOwner } from '../_lib/roles.js';
import { canAccessClientId } from '../_lib/clientaccess.js';
import { MAX_ACTIVE_SHARES, SHARE_DAYS } from '../_lib/reportshare.js';

// Client campaign report links (owner only). The campaign is frozen into the saved report at link time, so the client
// sees that copy, never live data. The link itself is the same /r/<token> page as a saved measurement report.
// GET    /api/campaign-report-shares                 -> { shares }
// POST   /api/campaign-report-shares { campaignId, title?, days? } -> { url }  (the hash still guards the page; an encrypted copy lets the owner read the link again)
// DELETE /api/campaign-report-shares?id=...          -> revokes the link
const tokenOf = () => { const b = crypto.getRandomValues(new Uint8Array(24)); return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const STATUS_LABEL = { planning: 'Planning', active: 'Active', closed: 'Closed' };

async function loadCampaign(env, data, campaignId) {
    const c = await env.DB.prepare('SELECT * FROM campaigns WHERE id = ? AND org_id = ?').bind(String(campaignId), data.auth.org.id).first();
    if (!c) return null;
    if (c.client_id && !(await canAccessClientId(env, data.auth, c.client_id))) return null; // a restricted client the owner cannot see names nothing
    const client = c.client_id ? await env.DB.prepare('SELECT name FROM clients WHERE id = ? AND org_id = ?').bind(c.client_id, data.auth.org.id).first() : null;
    const tasks = (await env.DB.prepare('SELECT title, status, due_on AS dueOn FROM tasks WHERE org_id = ? AND campaign_id = ? ORDER BY CASE status WHEN \'done\' THEN 1 WHEN \'doing\' THEN 0 ELSE 2 END, COALESCE(due_on, \'9999\') ASC, created_at DESC LIMIT 200').bind(data.auth.org.id, c.id).all()).results;
    const approvals = (await env.DB.prepare('SELECT title, status FROM approvals WHERE org_id = ? AND campaign_id = ? ORDER BY created_at DESC LIMIT 200').bind(data.auth.org.id, c.id).all()).results;
    return { campaign: c, clientName: client ? client.name : null, tasks, approvals };
}

// One row of the list. `campaign` is the campaign the frozen report was made for (read back from the saved copy), and
// `title` is kept only when it differs, so a link made with a plain campaign name shows the campaign once, not twice.
// `url` is filled only while the link is live and a saved copy exists; revoked or expired links never hand the token back.
async function shareRow(env, origin, s, nowSec) {
    let campaign = '', url = null;
    if (env.REPORTS) {
        try {
            const obj = await env.REPORTS.get(s.snapshotKey);
            if (obj) {
                const snap = JSON.parse(typeof obj.body === 'string' ? obj.body : await obj.text());
                if (snap.campaign && snap.campaign.name) campaign = String(snap.campaign.name);
            }
        } catch { /* the title still names the link */ }
    }
    if (!s.revokedAt && s.expiresAt > nowSec && s.urlEnc && mfaConfigured(env)) {
        try { url = origin + '/r/' + (await decryptSecret(env, s.urlEnc)); } catch { url = null; }
    }
    return {
        id: s.id, campaign, title: campaign && s.title === campaign ? '' : s.title,
        expiresAt: s.expiresAt, revokedAt: s.revokedAt, views: s.views, lastViewedAt: s.lastViewedAt, createdAt: s.createdAt,
        live: !s.revokedAt && s.expiresAt > nowSec,
        canCopy: !!url, url,
    };
}

export async function onRequestGet({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const nowSec = Math.floor(Date.now() / 1000);
    const origin = new URL(request.url).origin;
    const { results } = await env.DB.prepare(
        'SELECT id, snapshot_key AS snapshotKey, title, expires_at AS expiresAt, revoked_at AS revokedAt, views, last_viewed_at AS lastViewedAt, created_at AS createdAt, url_enc AS urlEnc FROM report_shares WHERE org_id = ? ORDER BY created_at DESC LIMIT 200',
    ).bind(data.auth.org.id).all();
    const rows = results.filter((s) => String(s.snapshotKey).includes('/campaign-'));
    const shares = await Promise.all(rows.map((s) => shareRow(env, origin, s, nowSec)));
    return json({ shares }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    if (!env.REPORTS) return json({ error: 'Report storage is not enabled.' }, 500);
    const orgId = data.auth.org.id, campaignId = String(b.campaignId || '');
    const loaded = campaignId ? await loadCampaign(env, data, campaignId) : null;
    if (!loaded) return json({ error: 'Campaign not found.' }, 404);
    const nowSec = Math.floor(Date.now() / 1000);
    const active = await env.DB.prepare('SELECT COUNT(*) AS n FROM report_shares WHERE org_id = ? AND revoked_at IS NULL AND expires_at > ?').bind(orgId, nowSec).first();
    if (active.n >= MAX_ACTIVE_SHARES) return json({ error: `Up to ${MAX_ACTIVE_SHARES} live links. Revoke old ones first.` }, 409);
    const days = Math.min(Math.max(parseInt(b.days, 10) || SHARE_DAYS.default, SHARE_DAYS.min), SHARE_DAYS.max);
    const c = loaded.campaign;
    const title = String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 120) || c.name;
    const snap = {
        kind: 'campaign', savedAt: new Date().toISOString(), organisation: data.auth.org.name, savedBy: data.auth.user.email,
        campaign: {
            name: c.name, description: c.description || null, status: c.status, statusLabel: STATUS_LABEL[c.status] || c.status,
            clientName: loaded.clientName, goal: c.goal || null, channels: c.channels || null,
            budgetSen: c.budget_sen ?? null, impressions: c.impressions ?? null, clicks: c.clicks ?? null, conversions: c.conversions ?? null,
            startsOn: c.starts_on || null, endsOn: c.ends_on || null,
            tasks: loaded.tasks, approvals: loaded.approvals,
        },
    };
    const body = JSON.stringify(snap, null, 2);
    const key = `${orgId}/campaign-${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}.json`;
    await env.REPORTS.put(key, body, { httpMetadata: { contentType: 'application/json' } });
    const bytes = new TextEncoder().encode(body);
    const fingerprint = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((x) => x.toString(16).padStart(2, '0')).join('');
    const who = data.auth.user.name || data.auth.user.email;
    await env.DB.prepare('INSERT OR IGNORE INTO snapshot_approvals (org_id, snapshot_key, approved_by, approved_at, sha256) VALUES (?,?,?,?,?)').bind(orgId, key, who, nowSec, fingerprint).run();
    const token = tokenOf(), id = crypto.randomUUID();
    // Keep a copy the owner can read again (the list on the Marketing screen), encrypted like every other stored secret.
    // The hash above still decides who gets in at /r/<token>; this copy only fills in the link for the owner.
    // Without an encryption key (MFA_ENCRYPTION_KEY) the link stays shown-once, as before: listed and revocable, not copyable.
    let urlEnc = null;
    if (mfaConfigured(env)) { try { urlEnc = await encryptSecret(env, token); } catch { urlEnc = null; } }
    await env.DB.prepare('INSERT INTO report_shares (id, org_id, snapshot_key, title, token_hash, expires_at, created_by, created_at, url_enc) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, key, title, await sha256(token), nowSec + days * 86400, data.auth.user.id, nowSec, urlEnc).run();
    await auditAs(env, data, request, 'campaign.report_shared', title, `${days} days`);
    return json({ ok: true, id, url: `${new URL(request.url).origin}/r/${token}`, expiresAt: nowSec + days * 86400 });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id') || '';
    const orgId = data.auth.org.id;
    const row = await env.DB.prepare('SELECT title, snapshot_key FROM report_shares WHERE id = ? AND org_id = ? AND revoked_at IS NULL').bind(id, orgId).first();
    if (!row || !String(row.snapshot_key).includes('/campaign-')) return json({ error: 'Link not found.' }, 404);
    await env.DB.prepare('UPDATE report_shares SET revoked_at = ? WHERE id = ? AND org_id = ?').bind(Math.floor(Date.now() / 1000), id, orgId).run();
    await auditAs(env, data, request, 'campaign.report_revoked', String(row.title), null);
    return json({ ok: true });
}
