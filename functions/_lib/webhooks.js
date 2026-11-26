// Webhooks: signed event delivery to an address the organisation chose.
//
//   emit()            finds the organisation's active webhooks for an event, records one delivery each and makes the first attempt.
//   attemptDelivery() one attempt: HMAC-signed POST, no redirects, 8s limit, behind a circuit breaker per webhook.
//   runWebhookJobs()  what the schedule does: retries what is due, then produces the events that come from data rather than from a request
//                     (article.matched, sentiment.alert, daily.digest).
//
// Retries: 3 attempts in all, 1 minute after the first failure, 5 minutes after the second. A 4xx answer (except 408 and 429) is a refusal
// that retrying will not change, so it fails at once. A delivery that is still failing a day after it was created is given up on.
// Every give-up is also written to failed_jobs so it is visible in one place.
import { isPublicHost } from './site.js';
import { encryptSecret, decryptSecret, mfaConfigured } from './totp.js';
import { withBreaker, CircuitOpenError } from './circuit-breaker.js';
import { fetchCandidates, findMentions, parseStored, withClientName } from './watchlist.js';
import { track } from './metrics.js';

export const EVENTS = ['article.matched', 'ai_detected', 'sentiment.alert', 'report.ready', 'daily.digest', 'live.alert']; // live.alert: see _lib/livealerts.js (LIVE_ALERTS=on)
export const MAX_WEBHOOKS = 10;            // per organisation
export const MAX_ATTEMPTS = 3;
export const RETRY_AFTER_SECONDS = [60, 300];
export const GIVE_UP_AFTER_SECONDS = 86400;
export const TIMEOUT_MS = 8000;
export const SIGNATURE_HEADER = 'X-PRVAIL-Signature';
const DIGEST_HOUR_UTC = 1;                 // 09:00 in Malaysia
const SENTIMENT_MIN_MENTIONS = 3;
const SENTIMENT_NEGATIVE_SHARE = 0.5;
const MAX_ARTICLES = 10;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">`. The timestamp is inside the signature so a captured request cannot be replayed later. */
export async function sign(secret, timestamp, body) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return `t=${timestamp},v1=${hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${body}`)))}`;
}

export const newSigningSecret = () => 'whsec_' + hex(crypto.getRandomValues(new Uint8Array(32)));

/** Webhook addresses must be public HTTPS websites: no local or internal hosts, no IP addresses, no credentials, no odd ports. */
export function validateWebhookUrl(input) {
    let u;
    try { u = new URL(String(input || '').trim()); } catch { return { error: 'Enter the full address, starting with https://.' }; }
    if (u.protocol !== 'https:') return { error: 'The address must start with https://.' };
    if (u.username || u.password) return { error: 'The address must not contain a user name or password.' };
    if (u.port && u.port !== '443') return { error: 'Use the normal HTTPS port.' };
    if (!isPublicHost(u.hostname)) return { error: 'Enter a public address. Local and internal addresses are not allowed.' };
    if (u.href.length > 500) return { error: 'That address is too long.' };
    u.hash = '';
    return { url: u.href };
}

export function validateEvents(input) {
    if (!Array.isArray(input) || !input.length) return { error: `Choose at least one event: ${EVENTS.join(', ')}.` };
    const bad = input.find((e) => !EVENTS.includes(e));
    if (bad !== undefined) return { error: `Unknown event "${String(bad).slice(0, 40)}". Choose from: ${EVENTS.join(', ')}.` };
    return { events: [...new Set(input)] };
}

export const webhooksReady = (env) => mfaConfigured(env);

const parseEvents = (text) => { try { const v = JSON.parse(text); return Array.isArray(v) ? v : []; } catch { return []; } };

async function post(url, headers, body, fetchFn) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
    try {
        const res = await fetchFn(url, { method: 'POST', headers, body, redirect: 'manual', signal: ac.signal });
        return res.status;
    } finally { clearTimeout(timer); }
}

const retryable = (status) => !(status >= 400 && status < 500 && status !== 408 && status !== 429);

/**
 * One attempt at one delivery. Updates the delivery row and the webhook's last status. Never throws.
 * A redirect is not followed (it could point somewhere internal) and counts as a refusal.
 */
export async function attemptDelivery(env, hook, delivery, { fetchFn = fetch, now = Math.floor(Date.now() / 1000) } = {}) {
    let status = null, error = null, permanent = false, skippedByCircuit = false;
    try {
        const secret = await decryptSecret(env, hook.secret_enc);
        const timestamp = now;
        const headers = {
            'Content-Type': 'application/json', 'User-Agent': 'PRVAIL-Webhooks/1', 'X-PRVAIL-Event': delivery.event, 'X-PRVAIL-Delivery': delivery.id,
            [SIGNATURE_HEADER]: await sign(secret, timestamp, delivery.payload),
        };
        status = await withBreaker(env, `webhook:${hook.id}`, async () => {
            const s = await post(hook.url, headers, delivery.payload, fetchFn);
            if (!(s >= 200 && s < 300)) { const e = new Error(`The receiver answered HTTP ${s}`); e.status = s; throw e; }
            return s;
        });
    } catch (e) {
        if (e instanceof CircuitOpenError) skippedByCircuit = true;
        else {
            status = Number.isFinite(e && e.status) ? e.status : null;
            error = e && e.name === 'AbortError' ? 'The receiver did not answer in time.' : String((e && e.message) || e).slice(0, 200);
            permanent = status !== null && !retryable(status);
        }
    }

    const attempts = delivery.attempts + (skippedByCircuit ? 0 : 1); // a call the breaker stopped never reached the receiver: it is not an attempt
    let next = 'success', nextAt = null;
    if (skippedByCircuit || error) {
        const expired = now - delivery.created_at >= GIVE_UP_AFTER_SECONDS;
        if (permanent || attempts >= MAX_ATTEMPTS || expired) next = 'failed';
        else { next = 'retrying'; nextAt = now + (skippedByCircuit ? 60 : RETRY_AFTER_SECONDS[Math.min(attempts, RETRY_AFTER_SECONDS.length) - 1]); }
        if (skippedByCircuit) error = 'Paused: this address has been failing, so deliveries are held back for a minute.';
    }
    try {
        await env.DB.prepare('UPDATE webhook_deliveries SET status = ?, attempts = ?, http_status = ?, error = ?, next_attempt_at = ?, delivered_at = ? WHERE id = ? AND org_id = ?')
            .bind(next, attempts, status, error, nextAt, next === 'success' ? now : null, delivery.id, delivery.org_id).run();
        if (next !== 'retrying') {
            await env.DB.prepare('UPDATE webhooks SET last_delivery_at = ?, last_status = ? WHERE id = ? AND org_id = ?').bind(now, next === 'success' ? 'success' : 'failed', hook.id, hook.org_id).run();
        }
        if (next === 'failed') {
            await env.DB.prepare('INSERT INTO failed_jobs (id, queue, payload, error, attempts, failed_at) VALUES (?, ?, ?, ?, ?, ?)')
                .bind(crypto.randomUUID(), 'webhooks', JSON.stringify({ webhookId: hook.id, deliveryId: delivery.id, event: delivery.event }), String(error || 'failed').slice(0, 500), attempts, new Date(now * 1000).toISOString()).run();
        }
    } catch (e) { console.error('webhook delivery bookkeeping failed', e && e.message); }
    track(env, 'webhook.delivery', [delivery.event, next], [attempts, status || 0], hook.org_id);
    return { status: next, httpStatus: status, attempts };
}

/** Records the event for every matching webhook of the organisation and makes the first attempt. Never throws. Returns the number of webhooks matched. */
export async function emit(env, orgId, event, data, { fetchFn, now = Math.floor(Date.now() / 1000), waitUntil = null } = {}) {
    try {
        if (!env.DB || !orgId || !EVENTS.includes(event) || !webhooksReady(env)) return 0;
        const { results } = await env.DB.prepare('SELECT id, org_id, url, events, secret_enc FROM webhooks WHERE org_id = ? AND active = 1').bind(orgId).all();
        const hooks = results.filter((h) => parseEvents(h.events).includes(event));
        const work = hooks.map(async (hook) => {
            const id = crypto.randomUUID();
            const payload = JSON.stringify({ id, event, createdAt: new Date(now * 1000).toISOString(), data });
            const delivery = { id, org_id: orgId, event, payload, attempts: 0, created_at: now };
            await env.DB.prepare('INSERT INTO webhook_deliveries (id, webhook_id, org_id, event, payload, status, attempts, created_at) VALUES (?,?,?,?,?,?,?,?)')
                .bind(id, hook.id, orgId, event, payload, 'pending', 0, now).run();
            await attemptDelivery(env, hook, delivery, { fetchFn, now });
        });
        const all = Promise.allSettled(work);
        if (waitUntil) waitUntil(all); else await all;
        return hooks.length;
    } catch (e) {
        console.error('webhook emit failed', e && e.message);
        return 0;
    }
}

/** Retries every delivery whose time has come. */
export async function retryDue(env, { fetchFn, now = Math.floor(Date.now() / 1000), limit = 40 } = {}) {
    // A platform-wide job: each row carries its own organisation, which every later statement is scoped by.
    const { results } = await env.DB.prepare("SELECT d.id, d.org_id, d.webhook_id, d.event, d.payload, d.attempts, d.created_at FROM webhook_deliveries d WHERE d.status = 'retrying' AND d.next_attempt_at <= ? ORDER BY d.next_attempt_at LIMIT ?").bind(now, limit).all();
    let retried = 0, ok = 0;
    for (const d of results) {
        const hook = await env.DB.prepare('SELECT id, org_id, url, secret_enc, active FROM webhooks WHERE id = ? AND org_id = ?').bind(d.webhook_id, d.org_id).first();
        if (!hook || !hook.active) {
            await env.DB.prepare("UPDATE webhook_deliveries SET status = 'failed', error = ?, next_attempt_at = NULL WHERE id = ? AND org_id = ?").bind('The webhook was removed or switched off.', d.id, d.org_id).run();
            continue;
        }
        const r = await attemptDelivery(env, hook, d, { fetchFn, now });
        retried++; if (r.status === 'success') ok++;
    }
    return { due: results.length, retried, succeeded: ok };
}

const metaGet = async (env, key) => { const r = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first(); return r ? r.value : null; };
const metaSet = (env, key, value) => env.DB.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, String(value)).run();

const brief = (m) => ({ id: m.id, kind: m.kind, title: String(m.title).slice(0, 300), url: m.url, source: m.source, publishedAt: m.publishedAt, sentiment: m.sentiment || null });

/**
 * Events that come from data. For each organisation with a webhook that wants them:
 *   article.matched  new coverage of a client since the last run (the first run only sets the starting point: nothing old is sent)
 *   sentiment.alert  a client's last 24 hours are mostly negative (at least 3 mentions, at least half negative), at most once a day
 *   daily.digest     one summary per organisation per day, at 09:00 Malaysia time or the first run after
 */
export async function produceDataEvents(env, { fetchFn, now = Math.floor(Date.now() / 1000) } = {}) {
    const out = { organisations: 0, matched: 0, alerts: 0, digests: 0 };
    if (!webhooksReady(env)) return out;
    // Which organisations want any of these events: a platform-wide read, reviewed; everything after it is scoped to one organisation.
    const { results } = await env.DB.prepare('SELECT org_id, events FROM webhooks WHERE active = 1').all();
    const wants = new Map();
    for (const r of results) {
        const set = wants.get(r.org_id) || new Set();
        for (const e of parseEvents(r.events)) set.add(e);
        wants.set(r.org_id, set);
    }
    const today = new Date(now * 1000).toISOString().slice(0, 10);
    const digestDue = new Date(now * 1000).getUTCHours() >= DIGEST_HOUR_UTC;
    for (const [orgId, events] of wants) {
        const wantMatch = events.has('article.matched'), wantAlert = events.has('sentiment.alert'), wantDigest = events.has('daily.digest') && digestDue && (await metaGet(env, `wh_digest:${orgId}`)) !== today;
        if (!wantMatch && !wantAlert && !wantDigest) continue;
        out.organisations++;
        const cursorKey = `wh_cursor:${orgId}`;
        const cursor = Number(await metaGet(env, cursorKey)) || 0;
        const since = Math.max(cursor, 0);
        const clients = (await env.DB.prepare('SELECT id, name, watchlist FROM clients WHERE org_id = ? AND archived_at IS NULL ORDER BY name LIMIT 50').bind(orgId).all()).results;
        const dayAgo = now - 86400;
        const digest = [];
        for (const c of clients) {
            const wl = withClientName(parseStored(c.watchlist), c.name);
            const rows = await fetchCandidates(env.DB, wl, Math.min(dayAgo, cursor || dayAgo), orgId);
            const { mentions } = findMentions(rows, wl);
            if (wantMatch && cursor) {
                const fresh = mentions.filter((m) => m.publishedAt > cursor);
                if (fresh.length) { await emit(env, orgId, 'article.matched', { client: { id: c.id, name: c.name }, count: fresh.length, articles: fresh.slice(0, MAX_ARTICLES).map(brief) }, { fetchFn, now }); out.matched++; }
            }
            const last24 = mentions.filter((m) => m.publishedAt > dayAgo);
            const neg = last24.filter((m) => m.sentiment === 'Negative').length;
            if (wantAlert && last24.length >= SENTIMENT_MIN_MENTIONS && neg / last24.length >= SENTIMENT_NEGATIVE_SHARE && (await metaGet(env, `wh_alert:${orgId}:${c.id}`)) !== today) {
                await metaSet(env, `wh_alert:${orgId}:${c.id}`, today);
                await emit(env, orgId, 'sentiment.alert', { client: { id: c.id, name: c.name }, windowHours: 24, mentions: last24.length, negative: neg, negativeShare: Math.round((neg / last24.length) * 100) / 100, articles: last24.filter((m) => m.sentiment === 'Negative').slice(0, MAX_ARTICLES).map(brief) }, { fetchFn, now });
                out.alerts++;
            }
            if (wantDigest) digest.push({ client: { id: c.id, name: c.name }, mentions: last24.length, positive: last24.filter((m) => m.sentiment === 'Positive').length, neutral: last24.filter((m) => m.sentiment === 'Neutral').length, negative: neg, top: last24.slice(0, 5).map(brief) });
        }
        if (wantDigest) {
            await metaSet(env, `wh_digest:${orgId}`, today); // marked first: a crash must not send the same digest twice
            await emit(env, orgId, 'daily.digest', { date: today, windowHours: 24, clients: digest }, { fetchFn, now });
            out.digests++;
        }
        if (wantMatch || !cursor) await metaSet(env, cursorKey, now);
    }
    return out;
}

/** The scheduled work. Each part is isolated: one failing never stops the others. */
export async function runWebhookJobs(env, opts = {}) {
    const out = {};
    try { out.retries = await retryDue(env, opts); } catch (e) { out.retries = { error: String((e && e.message) || e).slice(0, 120) }; console.error('webhook retries failed', e && e.message); }
    try { out.events = await produceDataEvents(env, opts); } catch (e) { out.events = { error: String((e && e.message) || e).slice(0, 120) }; console.error('webhook events failed', e && e.message); }
    return out;
}
