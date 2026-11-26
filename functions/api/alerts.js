import { json } from '../_lib/intel.js';
import { clientScope } from '../_lib/clientaccess.js';
import { liveAlertsOn } from '../_lib/livealerts.js';

const WINDOW_SECONDS = 7 * 86400;
const LIMIT = 20;

// GET /api/alerts   -> { enabled, alerts: [{ id, reason, client: { id, name }, title, url, source, publishedAt, sentiment, risk, riskConf, createdAt }] }
// The organisation's live crisis alerts from the last 7 days, newest first (see functions/_lib/livealerts.js). Only clients this person may
// see are included. With LIVE_ALERTS off: { enabled: false, alerts: [] }, so the dashboard shows nothing new.
export async function onRequestGet({ env, data }) {
    if (!data.auth) return json({ error: 'Please sign in.' }, 401);
    if (!liveAlertsOn(env)) return json({ enabled: false, alerts: [] }, 200, { 'Cache-Control': 'no-store' });
    const scope = clientScope(data.auth, 'client_id');
    const since = Math.floor(Date.now() / 1000) - WINDOW_SECONDS;
    const { results } = await env.DB.prepare(`SELECT id, reason, client_id, client_name, title, url, source, published_at, sentiment, risk, risk_conf, created_at
        FROM alerts WHERE org_id = ? AND created_at >= ? AND ${scope.clause} ORDER BY created_at DESC LIMIT ?`).bind(data.auth.org.id, since, ...scope.args, LIMIT).all();
    return json({
        enabled: true,
        alerts: results.map((r) => ({
            id: r.id, reason: r.reason, client: { id: r.client_id, name: r.client_name }, title: r.title, url: r.url, source: r.source,
            publishedAt: r.published_at, sentiment: r.sentiment, risk: r.risk, riskConf: r.risk_conf, createdAt: r.created_at,
        })),
    }, 200, { 'Cache-Control': 'no-store' });
}
