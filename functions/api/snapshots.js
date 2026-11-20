import { json } from '../_lib/intel.js';
import { onRequestGet as buildReport } from './report.js';
import { track } from '../_lib/metrics.js';
import { allowAttempt } from '../_lib/auth.js';
import { requireOwner } from '../_lib/roles.js';
import { isTenantKey } from '../_lib/tenant.js';
import { emit } from '../_lib/webhooks.js';

const SNAPSHOTS_PER_ORG_PER_DAY = 24; // stops one tenant filling R2 or burning report queries

// Barcelona Principle 7 (transparency): keep a dated, tamper-evident record of each report in R2, per organisation.
//   POST /api/snapshots            -> saves today's measurement report (built on the server, not supplied by the browser)
//   GET  /api/snapshots            -> lists this organisation's snapshots
//   GET  /api/snapshots?key=...    -> returns one snapshot (only if it belongs to this organisation)

export async function onRequestPost(ctx) {
    const { env, data, waitUntil } = ctx;
    const denied = requireOwner(data);
    if (denied) return denied;
    if (!env.REPORTS) return json({ error: 'Report storage is not enabled.' }, 500);
    const orgId = data.auth.org.id;
    if (!(await allowAttempt(env, `snapshot:${orgId}`, SNAPSHOTS_PER_ORG_PER_DAY, 86400))) {
        return json({ error: `Snapshot limit reached (${SNAPSHOTS_PER_ORG_PER_DAY} per day). Try again tomorrow.` }, 429);
    }

    const res = await buildReport({ request: new Request('https://internal/api/report?days=30'), env, data });
    const report = await res.json();
    if (report.error) return json({ error: report.error }, 500);

    const now = new Date();
    const key = `${orgId}/${now.toISOString().replace(/[:.]/g, '-')}.json`;
    const body = JSON.stringify({ savedAt: now.toISOString(), organisation: data.auth.org.name, savedBy: data.auth.user.email, report }, null, 2);
    await env.REPORTS.put(key, body, { httpMetadata: { contentType: 'application/json' }, customMetadata: { articles: String(report.outputs.articles), objectivesMet: String(report.impact.met), objectivesTotal: String(report.impact.total) } });
    track(env, 'snapshot_saved', [], [body.length], orgId);
    await emit(env, orgId, 'report.ready', { key, savedAt: now.toISOString(), days: 30 }, { waitUntil }); // the saved report is the one report the platform produces ahead of being asked for
    return json({ ok: true, key });
}

export async function onRequestGet({ request, env, data }) {
    if (!env.REPORTS) return json({ error: 'Report storage is not enabled.' }, 500);
    const orgId = data.auth.org.id;
    const key = new URL(request.url).searchParams.get('key');

    if (key) {
        if (!isTenantKey(data, key)) return json({ error: 'Not found.' }, 404); // a key from the address must be inside this organisation's own area
        const obj = await env.REPORTS.get(key);
        if (!obj) return json({ error: 'Not found.' }, 404);
        return new Response(obj.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    const listed = await env.REPORTS.list({ prefix: `${orgId}/`, limit: 100, include: ['customMetadata'] });
    const approvals = new Map((await env.DB.prepare('SELECT snapshot_key, approved_by, approved_at, sha256 FROM snapshot_approvals WHERE org_id = ?').bind(orgId).all()).results.map((r) => [r.snapshot_key, r]));
    const snapshots = listed.objects.map((o) => ({
        key: o.key, savedAt: o.uploaded, size: o.size,
        approval: approvals.has(o.key) ? { by: approvals.get(o.key).approved_by, at: approvals.get(o.key).approved_at, fingerprint: approvals.get(o.key).sha256 } : null,
        articles: Number((o.customMetadata || {}).articles || 0),
        objectivesMet: Number((o.customMetadata || {}).objectivesMet || 0),
        objectivesTotal: Number((o.customMetadata || {}).objectivesTotal || 0),
    })).sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt));
    return json({ snapshots }, 200, { 'Cache-Control': 'no-store' });
}

// PATCH /api/snapshots?key=...   (owner only) -> approves a snapshot: records who, when, and a SHA-256 fingerprint of its content now.
// The first approval stands; approving again changes nothing. The fingerprint lets anyone later check the saved file is still the one approved.
export async function onRequestPatch({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    if (!env.REPORTS) return json({ error: 'Report storage is not enabled.' }, 500);
    const orgId = data.auth.org.id;
    const key = new URL(request.url).searchParams.get('key');
    if (!key || !isTenantKey(data, key)) return json({ error: 'Not found.' }, 404);
    const obj = await env.REPORTS.get(key);
    if (!obj) return json({ error: 'Not found.' }, 404);
    const bytes = new Uint8Array(await new Response(obj.body).arrayBuffer());
    const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const who = data.auth.user.name || data.auth.user.email;
    await env.DB.prepare('INSERT OR IGNORE INTO snapshot_approvals (org_id, snapshot_key, approved_by, approved_at, sha256) VALUES (?,?,?,?,?)').bind(orgId, key, who, Math.floor(Date.now() / 1000), sha256).run();
    const row = await env.DB.prepare('SELECT approved_by, approved_at, sha256 FROM snapshot_approvals WHERE org_id = ? AND snapshot_key = ?').bind(orgId, key).first();
    return json({ ok: true, approval: { by: row.approved_by, at: row.approved_at, fingerprint: row.sha256 }, unchangedSinceApproval: row.sha256 === sha256 });
}
