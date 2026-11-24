import { json } from '../_lib/intel.js';
import { loadClient } from '../_lib/clientaccess.js';
import { allowAttempt } from '../_lib/auth.js';
import { auditAs } from '../_lib/audit.js';
import { tenantKey } from '../_lib/tenant.js';
import { PORTFOLIO_DAYS, portfolioCoverage } from '../_lib/portfolio.js';
import { track } from '../_lib/metrics.js';
import { ALL_TIME_DAYS, analyze, fetchCandidates, findMentions, mentionsPage, normalizeWatchlist, parseStored, summarize, withClientName } from '../_lib/watchlist.js';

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
// GET  /api/client-coverage?portfolio=1&days=7|30[&refresh=1][&export=csv] -> every client side by side (see _lib/portfolio.js)
// GET  /api/client-coverage?clientId=...&<period>&export=csv        -> every mention in the period as a CSV file (written to the audit log)
// GET  /api/client-coverage?clientId=...&<period>&list=1&offset=0&limit=25 -> the mentions themselves, a page at a time, newest first
// POST /api/client-coverage { watchlist, days }                    -> the same for an unsaved watchlist, so it can be tried before saving
// `coverage.truncated` is true when the period holds more candidate stories than one request examines; the newest are shown first and
// `coverage.coveredFrom` says how far back that reached. Choose a narrower period to see the older ones.
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    if (u.searchParams.get('portfolio') === '1') return portfolio({ request, env, data, u });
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

    if (u.searchParams.get('export') === 'csv') return exportCsv({ request, env, data, client, rows, effective, w, now });

    if (u.searchParams.get('list') === '1') {
        const offset = Math.max(0, parseInt(u.searchParams.get('offset') || '0', 10) || 0);
        const limit = Math.min(100, Math.max(1, parseInt(u.searchParams.get('limit') || '25', 10) || 25));
        return json({ ...base, ...mentionsPage(rows, effective, { offset, limit }), offset, limit }, 200, { 'Cache-Control': 'no-store' });
    }
    const coverage = analyze(rows, effective, { days: w.days, now, windowStart: w.windowStart, windowEnd: w.windowEnd, storedTerms: watchlist ? watchlist.include : [] });
    coverage.previous = await previousPeriod(env, { effective, orgId, w, now, current: rows });
    track(env, 'coverage_view', [w.custom ? 'custom' : String(w.days)], [rows.length], orgId); // a client's coverage was opened
    return json({ ...base, coverage, generatedAt: now }, 200, { 'Cache-Control': 'no-store' });
}

const PORTFOLIO_PER_HOUR = 30;
const PORTFOLIO_TTL = 300; // seconds a computed overview is reused (per person: what they may see differs)

/** All clients side by side (see _lib/portfolio.js). `days` is 7 or 30; `refresh=1` skips the short-lived cache; `export=csv` downloads it. */
async function portfolio({ request, env, data, u }) {
    const orgId = data.auth.org.id;
    const days = Number(u.searchParams.get('days') || 7);
    if (!PORTFOLIO_DAYS.includes(days)) return json({ error: `Choose ${PORTFOLIO_DAYS.join(' or ')} days.` }, 400);
    if (!(await allowAttempt(env, `cov-portfolio:${orgId}`, PORTFOLIO_PER_HOUR, 3600))) return json({ error: 'Too many requests. Try again shortly.' }, 429);
    track(env, 'portfolio_view', [String(days)], [1], orgId); // the All Clients overview was opened

    // Cached per organisation AND person: a person who may not see a restricted client must never be served another person's overview.
    const key = `portfolio:${tenantKey(data, data.auth.user.id, String(days))}`;
    let result = null;
    if (env.CACHE && u.searchParams.get('refresh') !== '1') { try { result = await env.CACHE.get(key, 'json'); } catch (e) { console.error('portfolio cache read failed', e && e.message); } }
    if (!result) {
        result = await portfolioCoverage(env, data.auth, { days });
        if (env.CACHE) { try { await env.CACHE.put(key, JSON.stringify(result), { expirationTtl: PORTFOLIO_TTL }); } catch (e) { console.error('portfolio cache write failed', e && e.message); } }
    }

    if (u.searchParams.get('export') === 'csv') {
        const lines = [['Client', 'Industry', `Period starts (UTC)`, 'Days', 'Mentions', 'Mentions before', 'Change %', 'Positive', 'Neutral', 'Negative', 'Net sentiment', 'Net sentiment before', 'Covers only the newest stories'].join(',')];
        for (const c of result.clients) {
            const p = c.previous;
            lines.push([c.name, c.industry, result.from, result.days, c.mentions, p ? p.mentions : '', p && p.mentions > 0 ? Math.round(((c.mentions - p.mentions) / p.mentions) * 100) : '',
                c.positive, c.neutral, c.negative, c.netSentiment ?? '', p && p.netSentiment !== null ? p.netSentiment : '', c.partial ? 'Yes' : ''].map(csvCell).join(','));
        }
        await auditAs(env, data, request, 'coverage.export', 'all clients', `${result.clients.length} clients, ${result.days} days from ${result.from}`);
        return new Response('﻿' + lines.join('\r\n') + '\r\n', { headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="coverage-all-clients-${result.from}_${result.days}d.csv"`,
            'Cache-Control': 'no-store',
        } });
    }
    return json(result, 200, { 'Cache-Control': 'no-store' });
}

/**
 * The same watchlist over the period just before this one, with the same length, so the screen can say what changed.
 * Not offered for "all time" (nothing comes before it), and withheld when either period was cut short by the row cap, because comparing
 * a complete period with a partial one would show a change that is not real.
 */
async function previousPeriod(env, { effective, orgId, w, now, current }) {
    if (!w.custom && w.days >= ALL_TIME_DAYS) return null;
    if (current.truncated) return null;
    const length = w.untilTs ? w.untilTs - w.sinceTs : w.days * DAY;
    const since = w.sinceTs - length, until = w.sinceTs;
    if (since < dayStart(FIRST_DAY)) return null;
    const rows = await fetchCandidates(env.DB, effective, since, orgId, until);
    if (rows.truncated) return null;
    const ymd = (t) => new Date(t * 1000).toISOString().slice(0, 10);
    return { ...summarize(rows, effective), from: ymd(since), to: ymd(until - 1) };
}

// One spreadsheet cell. A value that starts with = + - @ (or a tab or return) would run as a formula when opened in Excel, so it gets a leading apostrophe.
function csvCell(v) {
    if (typeof v === 'number' && Number.isFinite(v)) return String(v); // a real number (a negative one starts with -) is data, not a formula
    let s = String(v ?? '').replace(/\r?\n/g, ' ');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** Every mention in the period as a CSV file, for reports and for people who work in spreadsheets. The download is written to the audit log. */
async function exportCsv({ request, env, data, client, rows, effective, w, now }) {
    const { mentions } = findMentions(rows, effective);
    const ymd = (t) => new Date(t * 1000).toISOString().slice(0, 10);
    const from = w.from || ymd(w.sinceTs), to = w.to || ymd(now);
    const lines = [['Date (UTC)', 'Type', 'Source', 'Headline', 'Link', 'Sentiment', 'Sentiment set by', 'Sector', 'Audience', 'Matched term'].join(',')];
    for (const m of mentions) {
        lines.push([new Date(m.publishedAt * 1000).toISOString().slice(0, 10), m.kind === 'social' ? 'Social' : 'News', m.source, m.title, /^https?:\/\//i.test(m.url || '') ? m.url : '',
            m.sentiment || 'Untagged', m.reviewed ? 'Your team' : m.sentiment ? 'AI' : '', m.sector || '', m.audience || '', m.matchedTerm || ''].map(csvCell).join(','));
    }
    const slug = client.name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'client';
    await auditAs(env, data, request, 'coverage.export', client.name, `${mentions.length} mentions, ${from} to ${to}`);
    return new Response('﻿' + lines.join('\r\n') + '\r\n', { headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="coverage-${slug}-${from}_${to}.csv"`,
        'Cache-Control': 'no-store',
        'X-Rows-Truncated': rows.truncated ? '1' : '0',
    } });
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
