// GET /api/export — owner-only download of the organisation's own data as JSON.
// Covers the tables that belong to one organisation. Shared public coverage (items, social_posts) is not included.
// Audited. No secrets, session tokens or password hashes.
import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';

const TABLES = [
    { name: 'clients', sql: 'SELECT * FROM clients WHERE org_id = ?' },
    { name: 'contacts', sql: 'SELECT * FROM contacts WHERE org_id = ?' },
    { name: 'pitches', sql: 'SELECT * FROM pitches WHERE org_id = ?' },
    { name: 'objectives', sql: 'SELECT * FROM objectives WHERE org_id = ?' },
    { name: 'indicators', sql: 'SELECT * FROM indicators WHERE org_id = ?' },
    { name: 'tag_reviews', sql: 'SELECT * FROM tag_reviews WHERE org_id = ?' },
    { name: 'wa_connections', sql: 'SELECT id, client_id, label, include_in_coverage, message_count, last_message_at, created_at, activated_at FROM wa_connections WHERE org_id = ?' },
    { name: 'wa_messages', sql: 'SELECT id, client_id, direction, text, published_at, sector, sentiment, audience, risk, risk_conf FROM wa_messages WHERE org_id = ?' },
    { name: 'claim_checks', sql: 'SELECT id, user_id, created_by, created_at, content_hash FROM claim_checks WHERE org_id = ?' },
    { name: 'client_access', sql: 'SELECT client_id, user_id FROM client_access WHERE org_id = ?' },
    { name: 'usage', sql: 'SELECT metric, period, n FROM usage WHERE org_id = ?' },
];

export async function onRequestGet({ env, data, request }) {
    const auth = data.auth;
    if (!auth || auth.role !== 'owner') return json({ error: 'Only an organisation owner can export data.' }, 403);

    const orgId = auth.org.id;
    const out = { exportedAt: new Date().toISOString(), org: { id: orgId, name: auth.org.name, plan: auth.org.plan }, tables: {} };

    for (const t of TABLES) {
        try {
            const { results } = await env.DB.prepare(t.sql).bind(orgId).all();
            out.tables[t.name] = results || [];
        } catch (e) {
            out.tables[t.name] = { error: 'could not read' };
            console.error('export table failed', t.name, e && e.message);
        }
    }

    await auditAs(env, data, request, 'org.export', orgId, `exported ${Object.keys(out.tables).length} tables`);

    const body = JSON.stringify(out, null, 2);
    return new Response(body, {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': `attachment; filename="prvail-export-${orgId.slice(0, 8)}-${Date.now()}.json"`,
            'Cache-Control': 'no-store',
            'X-Requested-With': 'fetch',
        },
    });
}
