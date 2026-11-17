import { json } from '../_lib/intel.js';
import { requireOwner } from '../_lib/roles.js';

const PAGE = 100;

// GET /api/audit[?before=<unix seconds>]  -> owner only: this organisation's recent security-relevant actions, newest first.
// Entries older than the retention period are deleted automatically. Network addresses are stored masked.
export async function onRequestGet({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const before = parseInt(new URL(request.url).searchParams.get('before') || '', 10);
    const { results } = await env.DB.prepare(
        `SELECT id, actor, action, target, detail, ip, created_at AS createdAt FROM audit_log
         WHERE org_id = ? ${Number.isFinite(before) ? 'AND created_at < ?' : ''} ORDER BY created_at DESC, id LIMIT ?`,
    ).bind(...[data.auth.org.id, ...(Number.isFinite(before) ? [before] : []), PAGE + 1]).all();
    return json({ entries: results.slice(0, PAGE), hasMore: results.length > PAGE }, 200, { 'Cache-Control': 'no-store' });
}
