import { json } from '../_lib/intel.js';
import { requireSiteAdmin } from '../_lib/roles.js';

// GET /api/pilot-digest  (site admin only)
// One read-only summary of the beta cohort, from tables that already exist: the waitlist funnel, the trial funnel, and how
// far each organisation got (client -> approved report -> client link), plus what testers wrote and which screens they wrote
// from. Nothing here is sent anywhere; it is the evidence a grant panel or a weekly pilot review asks for.
const WINDOW_DAYS = 7;

export async function onRequestGet({ env, data }) {
    const denied = requireSiteAdmin(data); if (denied) return denied;
    const since = Math.floor(Date.now() / 1000) - WINDOW_DAYS * 86400;
    const round = (v) => (v === null || v === undefined ? null : Math.round(v * 10) / 10);

    const waitlist = await env.DB.prepare(
        'SELECT COUNT(*) AS total, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS recent, SUM(CASE WHEN contacted_at IS NOT NULL THEN 1 ELSE 0 END) AS contacted FROM waitlist',
    ).bind(since).first();
    const invites = await env.DB.prepare(
        'SELECT COUNT(*) AS issued, SUM(CASE WHEN used_at IS NULL AND revoked_at IS NULL AND expires_at > ? THEN 1 ELSE 0 END) AS unused, SUM(CASE WHEN used_at IS NOT NULL THEN 1 ELSE 0 END) AS used, SUM(CASE WHEN revoked_at IS NOT NULL THEN 1 ELSE 0 END) AS revoked FROM trial_invites',
    ).bind(Math.floor(Date.now() / 1000)).first();
    const orgs = await env.DB.prepare(
        `SELECT COUNT(*) AS total, SUM(CASE WHEN trial_ends_at IS NOT NULL THEN 1 ELSE 0 END) AS onTrial,
            SUM(CASE WHEN EXISTS (SELECT 1 FROM clients c WHERE c.org_id = orgs.id AND c.archived_at IS NULL) THEN 1 ELSE 0 END) AS withClient,
            SUM(CASE WHEN EXISTS (SELECT 1 FROM claim_checks k WHERE k.org_id = orgs.id) THEN 1 ELSE 0 END) AS withClaimCheck,
            SUM(CASE WHEN EXISTS (SELECT 1 FROM snapshot_approvals a WHERE a.org_id = orgs.id) THEN 1 ELSE 0 END) AS withApprovedReport,
            SUM(CASE WHEN EXISTS (SELECT 1 FROM report_shares s WHERE s.org_id = orgs.id AND s.revoked_at IS NULL) THEN 1 ELSE 0 END) AS withClientLink,
            SUM(CASE WHEN EXISTS (SELECT 1 FROM clients c WHERE c.org_id = orgs.id AND c.archived_at IS NULL)
                AND EXISTS (SELECT 1 FROM snapshot_approvals a WHERE a.org_id = orgs.id)
                AND EXISTS (SELECT 1 FROM report_shares s WHERE s.org_id = orgs.id AND s.revoked_at IS NULL) THEN 1 ELSE 0 END) AS activated
        FROM orgs`,
    ).first();
    const feedback = await env.DB.prepare(
        'SELECT COUNT(*) AS total, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS recent, AVG(rating) AS meanRating FROM feedback',
    ).bind(since).first();
    const byScreen = (await env.DB.prepare(
        'SELECT screen, COUNT(*) AS n, AVG(rating) AS meanRating FROM feedback GROUP BY screen ORDER BY n DESC LIMIT 8',
    ).all()).results.map((r) => ({ screen: r.screen || '(unknown)', n: r.n, meanRating: round(r.meanRating) }));
    const claimChecks = await env.DB.prepare(
        'SELECT COUNT(*) AS total, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS recent FROM claim_checks',
    ).bind(since).first();

    return json({
        windowDays: WINDOW_DAYS,
        generatedAt: new Date().toISOString(),
        waitlist: { total: waitlist.total, recent: waitlist.recent, contacted: waitlist.contacted },
        invites: { issued: invites.issued, unused: invites.unused, used: invites.used, revoked: invites.revoked },
        orgs: {
            total: orgs.total, onTrial: orgs.onTrial,
            withClient: orgs.withClient, withClaimCheck: orgs.withClaimCheck,
            withApprovedReport: orgs.withApprovedReport, withClientLink: orgs.withClientLink,
            activated: orgs.activated,
        },
        feedback: { total: feedback.total, recent: feedback.recent, meanRating: round(feedback.meanRating), byScreen },
        claimChecks: { total: claimChecks.total, recent: claimChecks.recent },
    }, 200, { 'Cache-Control': 'no-store' });
}
