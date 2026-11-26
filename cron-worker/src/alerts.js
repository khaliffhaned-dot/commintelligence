// The consumer for live crisis alerts (see docs/LIVE-ALERTS.md). K2 has no push handler for Workers: a subscription is read over HTTP
// (consume -> lease a batch for 5 minutes -> ack or nack). So a one-minute Cron Trigger drains the subscription here and hands each batch
// to the app's POST /api/cron/alerts, which does the matching with the same database and secrets as the rest of the app.
//
// Ack only after the app answered 200, so a batch is never lost; nack on any failure so K2 delivers it again soon. Delivery is at least once,
// which the app absorbs (one alert per organisation + client + article). Off unless LIVE_ALERTS=on and the K2 settings are present.
// Written without the Workers runtime so it can be tested.

// The trigger is ALERTS_CRON in jobs.js; it must match the extra entry in wrangler.jsonc "triggers" (added only when live alerts are switched on).

const on = (env) => String(env.LIVE_ALERTS || '').trim().toLowerCase() === 'on';
// K2_SUBSCRIPTION_ID is optional: without it the subscription is found or created by name (K2_SUBSCRIPTION_NAME, default "prvail_alerts",
// starting at "latest"). Creating it again with the same settings returns the same id, so this is safe on every run; the id is kept per isolate.
export const alertsConfigured = (env) => on(env) && !!(env.K2_ENDPOINT && env.K2_CONSUME_TOKEN && env.APP_URL && env.CRON_SECRET);
let knownSubscription = null;
export const _resetSubscriptionCache = () => { knownSubscription = null; };

/** The subscription id: K2_SUBSCRIPTION_ID if set, otherwise created (or found) by name. Null if K2 refused. */
export async function subscriptionId(env, fetchFn = fetch) {
    if (env.K2_SUBSCRIPTION_ID) return String(env.K2_SUBSCRIPTION_ID);
    if (knownSubscription) return knownSubscription;
    const name = String(env.K2_SUBSCRIPTION_NAME || 'prvail_alerts').replace(/[^A-Za-z0-9_]/g, '').slice(0, 128) || 'prvail_alerts';
    const res = await fetchFn(`${String(env.K2_ENDPOINT).replace(/\/$/, '')}/subscriptions`, {
        method: 'POST', headers: { Authorization: `Bearer ${env.K2_CONSUME_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, start_at: { type: 'latest' } }),
    });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    const id = body && body.result && body.result.id;
    if (id) knownSubscription = String(id);
    return knownSubscription;
}

const dec = new TextDecoder();
/** A record's base64 content as the JSON event it carries, or null if it is not one. */
export function decodeRecord(rec) {
    try {
        const bin = atob(String(rec && rec.content || ''));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const v = JSON.parse(dec.decode(bytes));
        return v && typeof v === 'object' ? v : null;
    } catch { return null; }
}

/**
 * Drains up to `maxBatches` batches from the subscription. Returns { batches, records, acked, nacked, alerts } or { skipped }.
 * Stops at the first empty poll or the first failure (the failed batch is released for redelivery).
 */
export async function drainAlerts(env, { fetchFn = fetch, maxBatches = 5, maxRecords = 100, workerId = 'prvail-alerts-cron' } = {}) {
    if (!alertsConfigured(env)) return { skipped: 'off' };
    const sub = await subscriptionId(env, fetchFn).catch(() => null);
    if (!sub) return { skipped: 'no-subscription', error: 'K2 did not return a subscription (check K2_CONSUME_TOKEN and K2_ENDPOINT)' };
    const base = `${String(env.K2_ENDPOINT).replace(/\/$/, '')}/subscriptions/${encodeURIComponent(sub)}`;
    const k2 = (path, body) => fetchFn(`${base}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${env.K2_CONSUME_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const out = { batches: 0, records: 0, acked: 0, nacked: 0, alerts: 0 };
    for (let i = 0; i < maxBatches; i++) {
        const res = await k2('/consume', { worker_id: workerId, max_records: maxRecords });
        if (!res.ok) { out.error = `K2 consume answered HTTP ${res.status}`; break; }
        const body = await res.json().catch(() => null);
        const batch = body && body.result;
        if (!batch || !batch.batch_id || !Array.isArray(batch.records) || !batch.records.length) break; // nothing waiting
        out.batches++; out.records += batch.records.length;
        const events = batch.records.map(decodeRecord).filter(Boolean);
        let ok = false;
        try {
            const app = await fetchFn(`${String(env.APP_URL).replace(/\/$/, '')}/api/cron/alerts`, {
                method: 'POST', headers: { 'X-Cron-Secret': env.CRON_SECRET, 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: JSON.stringify({ events }),
            });
            if (app.ok) { const j = await app.json().catch(() => ({})); out.alerts += Number(j.created) || 0; ok = true; }
            else out.error = `The app answered HTTP ${app.status}`;
        } catch (e) { out.error = `Could not reach the app: ${e && e.message}`; }
        const path = `/batches/${encodeURIComponent(batch.batch_id)}/${ok ? 'ack' : 'nack'}`;
        const r = await k2(path, { worker_id: workerId }).catch((e) => ({ ok: false, status: String(e && e.message) }));
        if (ok && r.ok) out.acked++;
        else if (!ok) { out.nacked++; break; }
        else { out.error = `K2 ack answered HTTP ${r.status}`; break; } // the lease runs out and K2 redelivers; the app ignores the repeats
    }
    return out;
}
