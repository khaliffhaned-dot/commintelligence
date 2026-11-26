// The all-time coverage archive: every tagged article is also streamed to a Cloudflare Basin Pipeline, which writes it to an Iceberg
// table in R2 (Basin Catalog). Year-on-year questions are then answered with Basin SQL, so D1 does not have to keep growing.
// See docs/COVERAGE-ARCHIVE.md for the Cloudflare setup.
//
// Off unless COVERAGE_ARCHIVE = "on". With it off nothing is sent and nothing is queried.
// Only SHARED coverage goes into the archive (the `items` table). Nothing organisation-specific is ever written there: no org id, no client,
// no watchlist, no tag review. Organisation scope is applied when reading, through the client's watchlist (functions/api/archive.js).
//
// Writing never breaks collection: every error is logged and swallowed, and the HTTP send has a short timeout.

export const ARCHIVE_SCHEMA_VERSION = 1;
export const SEND_BATCH = 200;          // rows per send; well under the stream's request size limit (about 300 bytes a row)
export const SEND_TIMEOUT_MS = 5000;     // the pull must not wait longer than this on the archive
export const DEFAULT_TABLE = 'prvail.coverage';

export const archiveEnabled = (env) => !!env && String(env.COVERAGE_ARCHIVE || '').toLowerCase() === 'on';
/** Writing needs the flag plus either a Worker binding to the stream or its HTTP ingest address. */
export const writerConfigured = (env) => archiveEnabled(env) && !!((env.COVERAGE_STREAM && typeof env.COVERAGE_STREAM.send === 'function') || isHttps(env.COVERAGE_STREAM_URL));
/** Reading needs the flag plus the Basin SQL account, bucket and token. */
export const readerConfigured = (env) => archiveEnabled(env) && !!(env.BASIN_ACCOUNT_ID && env.BASIN_BUCKET && env.BASIN_SQL_TOKEN);

const isHttps = (u) => typeof u === 'string' && /^https:\/\/[^\s]+$/i.test(u);
const str = (v, max) => (v === null || v === undefined || v === '' ? null : String(v).slice(0, max));
const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : null);

/**
 * One D1 `items` row as one archive record. Field names and types match docs/COVERAGE-ARCHIVE.md (schema.json).
 * published_year and published_month are worked out here so Basin SQL can group on them without date functions.
 */
export function toRecord(item, now = Math.floor(Date.now() / 1000)) {
    const published = int(item.published_at) ?? int(item.fetched_at) ?? now;
    const d = new Date(published * 1000);
    return {
        id: String(item.id),
        url: str(item.url, 2000),
        title: str(item.title, 1000) || '',
        source: str(item.source, 200),
        published_at: published,
        published_year: d.getUTCFullYear(),
        published_month: d.toISOString().slice(0, 7),
        sector: str(item.sector, 80),
        sentiment: str(item.sentiment, 20),
        audience: str(item.audience, 80),
        party: str(item.party, 40),
        language: str(item.language, 20),
        fetched_at: int(item.fetched_at) ?? now,
        archived_at: now,
        schema_version: ARCHIVE_SCHEMA_VERSION,
    };
}

function withTimeout(p, ms) {
    let timer;
    const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms); });
    return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

/**
 * Sends records to the stream, in batches. Uses the Worker binding when there is one, else the HTTP ingest address
 * (COVERAGE_STREAM_URL, with COVERAGE_STREAM_TOKEN as a Bearer token when the stream requires authentication).
 * Throws on the first failed batch; callers that must not fail use archiveItems().
 */
export async function sendRecords(env, records, { fetchFn = fetch, timeoutMs = SEND_TIMEOUT_MS } = {}) {
    let sent = 0;
    for (let i = 0; i < records.length; i += SEND_BATCH) {
        const batch = records.slice(i, i + SEND_BATCH);
        if (env.COVERAGE_STREAM && typeof env.COVERAGE_STREAM.send === 'function') {
            await withTimeout(env.COVERAGE_STREAM.send(batch), timeoutMs);
        } else {
            const headers = { 'Content-Type': 'application/json' };
            if (env.COVERAGE_STREAM_TOKEN) headers.Authorization = `Bearer ${env.COVERAGE_STREAM_TOKEN}`;
            const res = await withTimeout(fetchFn(env.COVERAGE_STREAM_URL, { method: 'POST', headers, body: JSON.stringify(batch) }), timeoutMs);
            if (!res.ok) throw new Error(`stream answered HTTP ${res.status}`);
        }
        sent += batch.length;
    }
    return sent;
}

/**
 * Archives the given (just tagged) articles. Reads them back from D1 so the archive gets the stored values, then sends them.
 * Never throws: returns { enabled, sent, error }. `items` is the shared coverage table (no org_id by design).
 */
export async function archiveItems(env, ids, opts = {}) {
    if (!writerConfigured(env)) return { enabled: false, sent: 0 };
    const list = [...new Set((ids || []).filter(Boolean).map(String))];
    if (!list.length) return { enabled: true, sent: 0 };
    let sent = 0;
    try {
        const rows = [];
        for (let i = 0; i < list.length; i += 90) {
            const chunk = list.slice(i, i + 90);
            const { results } = await env.DB.prepare(`SELECT id, url, title, source, published_at, fetched_at, sector, sentiment, audience, party FROM items WHERE id IN (${chunk.map(() => '?').join(',')}) AND classified = 1`).bind(...chunk).all();
            rows.push(...results);
        }
        const now = opts.now ?? Math.floor(Date.now() / 1000);
        sent = await sendRecords(env, rows.map((r) => toRecord(r, now)), opts);
        return { enabled: true, sent };
    } catch (e) {
        const error = String((e && e.message) || e).slice(0, 160);
        console.error('coverage archive send failed', error);
        return { enabled: true, sent, error };
    }
}
