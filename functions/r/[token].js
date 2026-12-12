import { sha256 } from '../_lib/intel.js';
import { gone, renderReport, renderCampaignReport } from '../_lib/reportshare.js';

// Public, no sign-in: /r/<token> shows the frozen, approved report the link was made for, until it expires or is revoked.
export async function onRequestGet({ env, params }) {
    const token = String(params.token || '');
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return gone('The link is incomplete.');
    const share = await env.DB.prepare('SELECT id, org_id, snapshot_key, title, expires_at, revoked_at FROM report_shares WHERE token_hash = ?').bind(await sha256(token)).first();
    const now = Math.floor(Date.now() / 1000);
    if (!share) return gone('The link is not recognised.');
    if (share.revoked_at) return gone('The sender turned this link off.');
    if (share.expires_at <= now) return gone('The link has expired.');
    if (!env.REPORTS || !share.snapshot_key.startsWith(share.org_id + '/')) return gone('The report is not available.');
    const approval = await env.DB.prepare('SELECT approved_by, approved_at, sha256 FROM snapshot_approvals WHERE org_id = ? AND snapshot_key = ?').bind(share.org_id, share.snapshot_key).first();
    const obj = approval && (await env.REPORTS.get(share.snapshot_key));
    if (!obj) return gone('The report is not available.');
    const bytes = new Uint8Array(await new Response(obj.body).arrayBuffer());
    const fingerprint = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    let snap; try { snap = JSON.parse(new TextDecoder().decode(bytes)); } catch { return gone('The report is not available.'); }
    await env.DB.prepare('UPDATE report_shares SET views = views + 1, last_viewed_at = ? WHERE id = ? AND org_id = ?').bind(now, share.id, share.org_id).run();
    const seal = { approvedBy: approval.approved_by, approvedAt: approval.approved_at, fingerprint: approval.sha256, intact: fingerprint === approval.sha256 };
    if (snap.kind === 'campaign') return renderCampaignReport(share, snap, seal);
    return renderReport(share, snap, seal);
}
