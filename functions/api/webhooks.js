import { json } from '../_lib/intel.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { encryptSecret } from '../_lib/totp.js';
import { EVENTS, MAX_WEBHOOKS, SIGNATURE_HEADER, newSigningSecret, validateEvents, validateWebhookUrl, webhooksReady, attemptDelivery } from '../_lib/webhooks.js';
import { circuitState, resetCircuit } from '../_lib/circuit-breaker.js';

const NOT_READY = 'Webhooks are not available yet: the platform has no encryption key set up for signing secrets.';
const present = async (env, h) => ({
    id: h.id, url: h.url, events: safeEvents(h.events), active: !!h.active, createdAt: h.created_at, lastDeliveryAt: h.last_delivery_at, lastStatus: h.last_status,
    circuit: ((await circuitState(env, `webhook:${h.id}`)) || {}).state || 'closed',
});
const safeEvents = (t) => { try { const v = JSON.parse(t); return Array.isArray(v) ? v : []; } catch { return []; } };

// All of this is for an organisation owner. The signing secret is shown once, when the webhook is created, and can never be read back.
//
// GET    /api/webhooks                       -> { webhooks, events }
// GET    /api/webhooks?id=...                -> that webhook with its most recent deliveries
// POST   /api/webhooks { url, events }      -> create; the response carries `secret` (once)
// POST   /api/webhooks?id=...&test=1         -> send a test event ("webhook.test") now and say how it went
// PATCH  /api/webhooks?id=... { active?, events?, url? }  -> change it; switching it on also closes a tripped circuit
// DELETE /api/webhooks?id=...                -> remove it and its delivery history
//
// Each delivery is a POST with the JSON body { id, event, createdAt, data } and these headers:
//   X-PRVAIL-Event, X-PRVAIL-Delivery, and X-PRVAIL-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with the secret>.
export async function onRequestGet({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const orgId = data.auth.org.id;
    const id = new URL(request.url).searchParams.get('id');
    if (id) {
        const h = await env.DB.prepare('SELECT id, url, events, active, created_at, last_delivery_at, last_status FROM webhooks WHERE id = ? AND org_id = ?').bind(id, orgId).first();
        if (!h) return json({ error: 'Not found.' }, 404);
        const { results } = await env.DB.prepare('SELECT id, event, status, attempts, http_status AS httpStatus, error, created_at AS createdAt, delivered_at AS deliveredAt, next_attempt_at AS nextAttemptAt FROM webhook_deliveries WHERE webhook_id = ? AND org_id = ? ORDER BY created_at DESC LIMIT 50').bind(id, orgId).all();
        return json({ webhook: await present(env, h), deliveries: results }, 200, { 'Cache-Control': 'no-store' });
    }
    const { results } = await env.DB.prepare('SELECT id, url, events, active, created_at, last_delivery_at, last_status FROM webhooks WHERE org_id = ? ORDER BY created_at DESC LIMIT 50').bind(orgId).all();
    return json({ webhooks: await Promise.all(results.map((h) => present(env, h))), events: EVENTS, limit: MAX_WEBHOOKS, signatureHeader: SIGNATURE_HEADER, ready: webhooksReady(env) }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    if (!webhooksReady(env)) return json({ error: NOT_READY }, 503);
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    const id = u.searchParams.get('id');

    if (id) { // a test delivery
        if (u.searchParams.get('test') !== '1') return json({ error: 'Nothing to do.' }, 400);
        const h = await env.DB.prepare('SELECT id, org_id, url, secret_enc FROM webhooks WHERE id = ? AND org_id = ?').bind(id, orgId).first();
        if (!h) return json({ error: 'Not found.' }, 404);
        const now = Math.floor(Date.now() / 1000), did = crypto.randomUUID();
        const payload = JSON.stringify({ id: did, event: 'webhook.test', createdAt: new Date(now * 1000).toISOString(), data: { message: 'This is a test event from PRVAiL.' } });
        await env.DB.prepare('INSERT INTO webhook_deliveries (id, webhook_id, org_id, event, payload, status, attempts, created_at) VALUES (?,?,?,?,?,?,?,?)').bind(did, h.id, orgId, 'webhook.test', payload, 'pending', MAX_ATTEMPTS_FOR_TEST - 1, now).run();
        const r = await attemptDelivery(env, h, { id: did, org_id: orgId, event: 'webhook.test', payload, attempts: MAX_ATTEMPTS_FOR_TEST - 1, created_at: now }, { now }); // one attempt, no retries
        return json({ ok: r.status === 'success', result: r.status, httpStatus: r.httpStatus });
    }

    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const url = validateWebhookUrl(b.url);
    if (url.error) return json({ error: url.error }, 400);
    const ev = validateEvents(b.events);
    if (ev.error) return json({ error: ev.error }, 400);
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM webhooks WHERE org_id = ?').bind(orgId).first();
    if (count.n >= MAX_WEBHOOKS) return json({ error: `Limit of ${MAX_WEBHOOKS} webhooks reached.` }, 400);
    const dup = await env.DB.prepare('SELECT id FROM webhooks WHERE org_id = ? AND url = ?').bind(orgId, url.url).first();
    if (dup) return json({ error: 'You already have a webhook for that address.' }, 409);

    const secret = newSigningSecret();
    const wid = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO webhooks (id, org_id, url, events, secret_enc, active, created_by, created_at) VALUES (?,?,?,?,?,1,?,?)')
        .bind(wid, orgId, url.url, JSON.stringify(ev.events), await encryptSecret(env, secret), data.auth.user.id, Math.floor(Date.now() / 1000)).run();
    await auditAs(env, data, request, 'webhook.create', wid, `${new URL(url.url).host} · ${ev.events.join(',')}`);
    return json({ ok: true, id: wid, secret, secretNote: 'Copy the secret now. It is not shown again.' });
}

const MAX_ATTEMPTS_FOR_TEST = 3; // a test is delivered once and never retried: it starts at the last attempt

export async function onRequestPatch({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const orgId = data.auth.org.id;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const h = await env.DB.prepare('SELECT id, url, events, active FROM webhooks WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!h) return json({ error: 'Not found.' }, 404);
    let url = h.url, events = safeEvents(h.events), active = h.active;
    if (b.url !== undefined) { const v = validateWebhookUrl(b.url); if (v.error) return json({ error: v.error }, 400); url = v.url; }
    if (b.events !== undefined) { const v = validateEvents(b.events); if (v.error) return json({ error: v.error }, 400); events = v.events; }
    if (b.active !== undefined) active = b.active ? 1 : 0;
    await env.DB.prepare('UPDATE webhooks SET url = ?, events = ?, active = ? WHERE id = ? AND org_id = ?').bind(url, JSON.stringify(events), active, id, orgId).run();
    if (active && !h.active) await resetCircuit(env, `webhook:${id}`);
    const what = [b.active !== undefined ? (active ? 'on' : 'off') : null, b.url !== undefined ? 'address' : null, b.events !== undefined ? 'events' : null].filter(Boolean).join(',');
    await auditAs(env, data, request, active ? 'webhook.update' : 'webhook.deactivate', id, what);
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const orgId = data.auth.org.id;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const h = await env.DB.prepare('SELECT id, url FROM webhooks WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!h) return json({ error: 'Not found.' }, 404);
    await env.DB.batch([
        env.DB.prepare('DELETE FROM webhook_deliveries WHERE webhook_id = ? AND org_id = ?').bind(id, orgId),
        env.DB.prepare('DELETE FROM webhooks WHERE id = ? AND org_id = ?').bind(id, orgId),
    ]);
    await auditAs(env, data, request, 'webhook.delete', id, new URL(h.url).host);
    return json({ ok: true });
}
