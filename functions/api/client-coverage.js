import { json } from '../_lib/intel.js';
import { loadClient } from '../_lib/clientaccess.js';
import { allowAttempt } from '../_lib/auth.js';
import { ALL_TIME_DAYS, analyze, fetchCandidates, mentionsPage, normalizeWatchlist, parseStored, withClientName } from '../_lib/watchlist.js';

const MAX_DAYS = ALL_TIME_DAYS; // up to "all time"
const PER_ORG_PER_HOUR = 200; // each request scans stored coverage, so keep it bounded
const FIRST_DAY = '2000-01-01'; // the earliest date a custom range may start on
const DAY = 86400;

const windowDays = (v) => Math.min(Math.max(parseInt(v || '30', 10) || 30, 1), MAX_DAYS);

const dayStart = (ymd) => Math.floor(Date.parse(ymd + 'T00:00:00Z') / 1000);
const validDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;

/**
 * The period to look at: either a preset number of days ending now, or any custom dates (from and to, both inclusive, UTC).
 * Returns { days, sinceTs, untilTs, windowStart, windowEnd, from, to, custom } or { error }.
 */
export function parseWindow(params, now = Math.floor(Date.now() / 1000)) {
    const from = params.get('from'), to = params.get('to');
    if (from || to) {
        const today = new Date(now * 1000).toISOString().slice(0, 10);
        if (!validDay(from)) return { error: 'Choose a valid start date (YYYY-MM-DD).' };
        const end = to || today;
        if (!validDay(end)) return { error: 'Choose a valid end date (YYYY-MM-DD).' };
        if (from < FIRST_DAY) return { error: `The start date cannot be before ${FIRST_DAY}.` };
        if (end > today) return { error: 'The end date cannot be in the future.' };
        if (from > end) return { error: 'The start date must be on or before the end date.' };
        const sinceTs = dayStart(from), untilTs = dayStart(end) + DAY; // the end day is included
        return { days: Math.ceil((untilTs - sinceTs) / DAY), sinceTs, untilTs, windowStart: sinceTs, windowEnd: untilTs - 1, from, to: end, custom: true };
    }
    const days = windowDays(params.get('days'));
    return { days, sinceTs: now - days * DAY, untilTs: null, from: null, to: null, custom: false };
}

// GET  /api/client-coverage?clientId=...&days=30                  -> mentions of this client's watchlist in stored coverage (preset period)
// GET  /api/client-coverage?clientId=...&from=2024-03-01&to=2024-03-31   -> the same for ANY dates (to defaults to today)
// GET  /api/client-coverage?clientId=...&<period>&list=1&offset=0&limit=25 -> the mentions themselves, a page at a time, newest first
// POST /api/client-coverage { watchlist, days }                    -> the same for an unsaved watchlist, so it can be tried before saving
// `coverage.truncated` is true when the period holds more candidate stories than one request examines; the newest are shown first and
// `coverage.coveredFrom` says how far back that reached. Choose a narrower period to see the older ones.
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    const clientId = u.searchParams.get('clientId');
    if (!clientId) return json({ error: 'Missing clientId.' }, 400);
    const client = await loadClient(env, data.auth, clientId, { columns: 'id, name, industry, watchlist' });
    if (!client) return json({ error: 'Not found.' }, 404);

    const now = Math.floor(Date.now() / 1000);
    const w = parseWindow(u.searchParams, now);
    if (w.error) return json({ error: w.error }, 400);
    const watchlist = parseStored(client.watchlist);
    const base = { client: { id: client.id, name: client.name }, days: w.days, range: { from: w.from, to: w.to, custom: w.custom }, watchlist };
    if (!(await allowAttempt(env, `cov:${orgId}`, PER_ORG_PER_HOUR, 3600))) return json({ error: 'Too many requests. Try again shortly.' }, 429);

    const effective = withClientName(watchlist, client.name); // the saved watchlist (if any) plus the client's own name
    const rows = await fetchCandidates(env.DB, effective, w.sinceTs, orgId, w.untilTs);

    if (u.searchParams.get('list') === '1') {
        const offset = Math.max(0, parseInt(u.searchParams.get('offset') || '0', 10) || 0);
        const limit = Math.min(100, Math.max(1, parseInt(u.searchParams.get('limit') || '25', 10) || 25));
        return json({ ...base, ...mentionsPage(rows, effective, { offset, limit }), offset, limit }, 200, { 'Cache-Control': 'no-store' });
    }
    return json({ ...base, coverage: analyze(rows, effective, { days: w.days, now, windowStart: w.windowStart, windowEnd: w.windowEnd, storedTerms: watchlist ? watchlist.include : [] }), generatedAt: now }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const wl = normalizeWatchlist(b.watchlist === undefined ? {} : b.watchlist);
    if (wl.error || !wl.value) return json({ error: wl.error || 'Add at least one brand name or alias to look for.' }, 400);
    const orgId = data.auth.org.id;
    if (!(await allowAttempt(env, `cov:${orgId}`, PER_ORG_PER_HOUR, 3600))) return json({ error: 'Too many requests. Try again shortly.' }, 429);

    const days = windowDays(b.days);
    const now = Math.floor(Date.now() / 1000);
    const rows = await fetchCandidates(env.DB, wl.value, now - days * 86400, orgId);
    return json({ days, watchlist: wl.value, coverage: analyze(rows, wl.value, { days, now, latest: 12 }), generatedAt: now }, 200, { 'Cache-Control': 'no-store' });
}
