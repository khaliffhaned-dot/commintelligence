// API keys. A key (prv_ + 40 hex) lets a tool READ coverage as a viewer: GET requests to the routes listed here, nothing else.
// Only its SHA-256 is stored. The middleware calls apiKeyAuth() when a request carries "Authorization: Bearer prv_...".
import { sha256 } from './intel.js';

/** The only routes a key can read. Anything else (members, audit, settings, other keys, exports) answers 403. */
export const KEY_READABLE = ['/api/feed', '/api/overview', '/api/sectors', '/api/stats', '/api/topics', '/api/regions', '/api/search', '/api/report', '/api/social', '/api/social-pulse', '/api/alerts', '/api/client-coverage', '/api/reputation', '/api/spike-rules'];

export const newKey = () => 'prv_' + [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const hashKey = (key) => sha256(key);
export const bearerKey = (request) => { const m = /^Bearer (prv_[0-9a-f]{40})$/.exec(request.headers.get('Authorization') || ''); return m ? m[1] : null; };

/** The auth object for a valid, unrevoked key, shaped like a signed-in viewer (so every route's own organisation checks apply unchanged), or null. */
export async function apiKeyAuth(env, key) {
    const row = await env.DB.prepare(
        `SELECT k.id, k.org_id AS orgId, k.name, o.name AS orgName, o.trial_ends_at AS trialEndsAt, o.plan, o.risk_min_conf AS riskMinConf
         FROM api_keys k JOIN orgs o ON o.id = k.org_id WHERE k.key_hash = ? AND k.revoked_at IS NULL`,
    ).bind(await hashKey(key)).first();
    if (!row) return null;
    const t = Math.floor(Date.now() / 1000);
    try { await env.DB.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ? AND org_id = ? AND (last_used_at IS NULL OR last_used_at < ?)').bind(t, row.id, row.orgId, t - 60).run(); } catch { /* not worth failing a read */ }
    return {
        user: { id: 'apikey:' + row.id, email: 'apikey:' + row.name, name: row.name, emailVerified: true, mfaEnabled: false, platformAdmin: false },
        org: { id: row.orgId, name: row.orgName, trialEndsAt: row.trialEndsAt ?? null, plan: row.plan || 'free', riskMinConf: row.riskMinConf ?? 60 },
        role: 'viewer', apiKey: true, session: { id: 'apikey' },
    };
}
