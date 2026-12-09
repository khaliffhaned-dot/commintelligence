import { detect3R } from './r3.js';
// Live crisis alerts over a Cloudflare K2 stream. Off unless LIVE_ALERTS=on (see docs/LIVE-ALERTS.md).
//
//   Producer   publishCoverage()       called by tagItems() (functions/_lib/ingest.js) for the articles it has just tagged: one compact
//                                      event per article onto the stream, through a K2 binding (COVERAGE_STREAM, Workers) or the stream's
//                                      HTTP /produce endpoint (K2_PRODUCE_URL [+ K2_PRODUCE_TOKEN], what a Pages Function uses).
//   Consumer   processCoverageEvents() run by POST /api/cron/alerts, which cron-worker/src/alerts.js calls with each batch it pulls from the
//                                      stream's subscription. For every event it finds the organisations whose client watchlists match the
//                                      headline and, for Negative or risk-flagged articles, records one alert per organisation + client +
//                                      article, sends the "live.alert" webhook event and emails the organisation's owners.
//
// K2 delivers at least once, so the consumer is idempotent: the alerts table is UNIQUE (org_id, client_id, item_id) and only a row that was
// really inserted is sent on. With the flag off, the producer sends nothing and the consumer does nothing; the 30-minute path is unchanged.
import { compile, parseStored, withClientName } from './watchlist.js';
import { emit } from './webhooks.js';
import { emailConfigured, sendEmail } from './email.js';
import { DEFAULT_MIN_CONF } from './risk.js';
import { waAlertsConfigured, whatsappAlert } from './wa-alerts.js';

export const EVENT_TYPE = 'coverage.tagged';
export const EVENT_VERSION = 1;
export const MAX_EVENTS_PER_CALL = 500;     // what /api/cron/alerts accepts in one request
export const MAX_AGE_SECONDS = 2 * 86400;   // an article published longer ago than this is old news: no alert (the backlog, a re-tag)
const PRODUCE_CHUNK = 200;                  // records per send(); each event is well under 1 KB, the K2 request limit is 5 MB
const MAX_CLIENTS = 5000;
const MAX_EMAIL_RECIPIENTS = 5;
const MAX_EMAIL_ALERTS = 10;

export const liveAlertsOn = (env) => String((env && env.LIVE_ALERTS) || '').trim().toLowerCase() === 'on';
const hasBinding = (env) => !!(env.COVERAGE_STREAM && typeof env.COVERAGE_STREAM.send === 'function');
const hasHttp = (env) => typeof env.K2_PRODUCE_URL === 'string' && /^https:\/\//i.test(env.K2_PRODUCE_URL);
/** The producer runs only with the flag on AND a way to reach the stream. */
export const producerReady = (env) => liveAlertsOn(env) && (hasBinding(env) || hasHttp(env));

const str = (v, max) => (typeof v === 'string' && v ? v.slice(0, max) : null);
const int = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.round(Number(v)) : null);

/** One tagged article (an items row, or the shape tagItems() builds) as the compact event that goes on the stream. */
export function coverageEvent(row) {
    return {
        type: EVENT_TYPE, v: EVENT_VERSION,
        id: String(row.id), url: str(row.url, 1000), title: String(row.title || '').slice(0, 300), source: str(row.source, 120),
        published_at: int(row.published_at ?? row.publishedAt), sentiment: str(row.sentiment, 20), sector: str(row.sector, 80),
        risk: str(row.risk, 40), risk_conf: int(row.risk_conf ?? row.riskConf),
    };
}

/** The events to publish for a set of tagged rows: one per article, rows without an id or a headline are left out. */
export const buildEvents = (rows) => {
    const seen = new Set(), out = [];
    for (const r of rows || []) {
        if (!r || !r.id || !r.title || seen.has(String(r.id))) continue;
        seen.add(String(r.id));
        out.push(coverageEvent(r));
    }
    return out;
};

const enc = new TextEncoder();
const toBase64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); };
const produceUrl = (u) => (/\/produce\/?$/.test(u) ? u : u.replace(/\/$/, '') + '/produce');

async function sendChunk(env, events, fetchFn) {
    const headers = { 'event-type': EVENT_TYPE };
    if (hasBinding(env)) {
        // send() does not throw; it answers { success, error: { retryable, message } }. Only a retryable failure is tried again (once):
        // a non-retryable one may already have been stored, and the consumer copes with a duplicate anyway.
        const records = events.map((e) => ({ content: enc.encode(JSON.stringify(e)), headers }));
        let r = await env.COVERAGE_STREAM.send(records);
        if (r && !r.success && r.error && r.error.retryable) r = await env.COVERAGE_STREAM.send(records);
        if (!r || !r.success) throw new Error(`K2 send failed: ${String((r && r.error && r.error.message) || 'no result').slice(0, 160)}`);
        return;
    }
    const body = JSON.stringify({ records: events.map((e) => ({ content: toBase64(enc.encode(JSON.stringify(e))), headers })) });
    const h = { 'Content-Type': 'application/json' };
    if (env.K2_PRODUCE_TOKEN) h.Authorization = `Bearer ${env.K2_PRODUCE_TOKEN}`;
    let res = await fetchFn(produceUrl(env.K2_PRODUCE_URL), { method: 'POST', headers: h, body });
    if (res.status >= 500 || res.status === 429) res = await fetchFn(produceUrl(env.K2_PRODUCE_URL), { method: 'POST', headers: h, body });
    if (!res.ok) throw new Error(`K2 produce answered HTTP ${res.status}`);
}

/**
 * Publishes one event per tagged article. Never throws: collection must not fail because the stream is unreachable (the 30-minute webhook
 * run still covers it). Returns { published } or { published: 0, skipped } / { published, error }.
 */
export async function publishCoverage(env, rows, { fetchFn = fetch } = {}) {
    if (!producerReady(env)) return { published: 0, skipped: 'off' };
    const events = buildEvents(rows);
    let published = 0;
    try {
        for (let i = 0; i < events.length; i += PRODUCE_CHUNK) {
            const chunk = events.slice(i, i + PRODUCE_CHUNK);
            await sendChunk(env, chunk, fetchFn);
            published += chunk.length;
        }
        return { published };
    } catch (e) {
        console.error('live alerts: publishing failed', e && e.message);
        return { published, error: String((e && e.message) || e).slice(0, 160) };
    }
}

// ---- consumer ----

/** Checks one event from the stream. Returns the cleaned event, or null for anything that is not a coverage event. */
export function parseEvent(e) {
    if (!e || typeof e !== 'object' || e.type !== EVENT_TYPE) return null;
    if (typeof e.id !== 'string' || !e.id || e.id.length > 128 || typeof e.title !== 'string' || !e.title.trim()) return null;
    return coverageEvent(e);
}

const isRisky = (ev, minConf) => !!ev.risk && ev.risk !== 'none' && (ev.risk_conf ?? 0) >= minConf;
/** Why an event is an alert for an organisation with this risk threshold: any of 'negative', 'risk' and '3r' joined with '+', or null. A 3R alert needs heated wording about race, religion or royalty (see r3.js). */
export function alertReason(ev, minConf = DEFAULT_MIN_CONF) {
    const parts = [];
    if (ev.sentiment === 'Negative') parts.push('negative');
    if (isRisky(ev, minConf)) parts.push('risk');
    const r3 = ev.title ? detect3R(ev.title) : null;
    if (r3 && r3.heated) parts.push('3r');
    return parts.length ? parts.join('+') : null;
}

/** The same rule as findMentions() in watchlist.js: a brand term in the headline and no exclusion term. */
const mentions = (c, title) => !!(c.include && c.include.test(title) && !(c.exclude && c.exclude.test(title)));

async function loadClients(env) {
    // A platform-wide system job (reviewed in tests/tenant-isolation.test.js): every row carries its own org_id, and each later statement
    // (the alert insert, the webhook emit, the owners' addresses) is scoped by that org_id.
    const { results } = await env.DB.prepare(
        'SELECT c.id, c.org_id, c.name, c.watchlist, o.risk_min_conf AS riskMinConf FROM clients c JOIN orgs o ON o.id = c.org_id WHERE c.archived_at IS NULL LIMIT ?',
    ).bind(MAX_CLIENTS).all();
    return results.map((c) => ({ id: c.id, orgId: c.org_id, name: c.name, minConf: c.riskMinConf ?? DEFAULT_MIN_CONF, re: compile(withClientName(parseStored(c.watchlist), c.name)) }));
}

const alertData = (a) => ({
    id: a.id, reason: a.reason, client: { id: a.clientId, name: a.clientName },
    article: { id: a.itemId, title: a.title, url: a.url, source: a.source, publishedAt: a.publishedAt, sentiment: a.sentiment, risk: a.risk, riskConf: a.riskConf },
    createdAt: new Date(a.createdAt * 1000).toISOString(),
});

async function emailOwners(env, orgId, alerts) {
    const { results } = await env.DB.prepare("SELECT u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.role = 'owner' AND u.email_verified_at IS NOT NULL ORDER BY u.created_at LIMIT ?")
        .bind(orgId, MAX_EMAIL_RECIPIENTS).all();
    if (!results.length) return 0;
    const shown = alerts.slice(0, MAX_EMAIL_ALERTS);
    const subject = alerts.length === 1 ? `Live alert: ${alerts[0].clientName} in ${alerts[0].source || 'the news'}` : `Live alerts: ${alerts.length} new stories about your clients`;
    const lines = shown.map((a) => `- ${a.clientName} (${a.reason.replace(/\+/g, ' and ').replace('3r', '3R issue')}): ${a.title}${a.source ? ` (${a.source})` : ''}${a.url ? `\n  ${a.url}` : ''}`);
    if (alerts.length > shown.length) lines.push(`…and ${alerts.length - shown.length} more on the dashboard.`);
    const text = ['New coverage needs attention.', '', ...lines, '', 'These alerts come from AI tags on headlines and can be wrong. Open PRVAIL to review them.'].join('\n');
    let sent = 0;
    for (const r of results) { const out = await sendEmail(env, { to: r.email, subject, text }); if (out.sent) sent++; }
    return sent;
}

/**
 * Handles a batch of coverage events from the stream. Returns a summary. Idempotent: a redelivered event creates nothing new and sends nothing.
 * Throws only when the database cannot be read or written, so the caller can leave the batch on the stream to be delivered again.
 */
export async function processCoverageEvents(env, rawEvents, { fetchFn, now = Math.floor(Date.now() / 1000) } = {}) {
    const out = { events: 0, alertable: 0, created: 0, duplicates: 0, webhooks: 0, emails: 0 };
    if (!liveAlertsOn(env)) return { ...out, skipped: 'off' };
    const events = (Array.isArray(rawEvents) ? rawEvents : []).slice(0, MAX_EVENTS_PER_CALL).map(parseEvent).filter(Boolean);
    out.events = events.length;
    // Negative or flagged, and recent. The risk threshold is per organisation, so a flag is kept here and judged per client below.
    const candidates = events.filter((e) => (e.sentiment === 'Negative' || (e.risk && e.risk !== 'none')) && !(e.published_at && e.published_at < now - MAX_AGE_SECONDS));
    out.alertable = candidates.length;
    if (!candidates.length) return out;

    const clients = await loadClients(env);
    const insert = env.DB.prepare(`INSERT OR IGNORE INTO alerts (id, org_id, client_id, client_name, item_id, reason, title, url, source, published_at, sentiment, risk, risk_conf, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const byOrg = new Map();
    for (const ev of candidates) {
        for (const c of clients) {
            const reason = alertReason(ev, c.minConf);
            if (!reason || !mentions(c.re, ev.title)) continue;
            const a = { id: crypto.randomUUID(), orgId: c.orgId, clientId: c.id, clientName: c.name, itemId: ev.id, reason, title: ev.title, url: ev.url, source: ev.source, publishedAt: ev.published_at, sentiment: ev.sentiment, risk: ev.risk, riskConf: ev.risk_conf, createdAt: now };
            const r = await insert.bind(a.id, a.orgId, a.clientId, a.clientName, a.itemId, a.reason, a.title, a.url, a.source, a.publishedAt, a.sentiment, a.risk, a.riskConf, a.createdAt).run();
            if (!(r && r.meta && r.meta.changes)) { out.duplicates++; continue; }
            out.created++;
            const list = byOrg.get(a.orgId) || [];
            list.push(a);
            byOrg.set(a.orgId, list);
        }
    }

    // Side effects only for rows that were really inserted. Each part is isolated: a failing webhook or mail never undoes the alert.
    for (const [orgId, alerts] of byOrg) {
        for (const a of alerts) {
            const n = await emit(env, orgId, 'live.alert', alertData(a), { fetchFn, now });
            out.webhooks += n;
            if (n) { try { await env.DB.prepare('UPDATE alerts SET webhooks = ? WHERE id = ? AND org_id = ?').bind(n, a.id, orgId).run(); } catch (e) { console.error('live alerts: bookkeeping failed', e && e.message); } }
        }
        if (waAlertsConfigured(env)) {
            try { out.whatsapp = (out.whatsapp || 0) + await whatsappAlert(env, orgId, alerts); } catch (e) { console.error('live alerts: whatsapp failed', e && e.message); }
        }
        if (emailConfigured(env)) {
            try {
                const sent = await emailOwners(env, orgId, alerts);
                out.emails += sent;
                if (sent) for (const a of alerts) await env.DB.prepare('UPDATE alerts SET emailed = 1 WHERE id = ? AND org_id = ?').bind(a.id, orgId).run();
            } catch (e) { console.error('live alerts: email failed', e && e.message); }
        }
    }
    return out;
}
