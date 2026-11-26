// Basin SQL for the coverage archive: the period rules, the query builder and the REST call. Kept apart from the route so it can be tested.
//
// Basin SQL's REST API takes one SQL string and has no bound parameters, so safety comes from how the string is built:
//   - the table name comes from configuration and must look like namespace.table (lowercase letters, digits, underscores);
//   - column names are fixed in this file; the only choice the caller makes (year or month) picks one of two fixed columns;
//   - numbers (the period bounds) are integers worked out here, never text from the request;
//   - watchlist terms are reduced to letters, digits and single spaces (the same way the query normalises headlines), so a term can hold
//     no quote, backslash or operator at all, and are then quoted with '' escaping as a second guard;
//   - every query has a LIMIT, the period is capped, and the number of terms is capped.

export const GRANULARITIES = { year: 'published_year', month: 'published_month' };
export const MAX_YEARS = 10;
export const MAX_MONTHS = 36;
export const DEFAULT_YEARS = 5;
export const DEFAULT_MONTHS = 24;
export const FIRST_YEAR = 2000;
export const MAX_TERMS = 60;
export const TOP_OUTLETS = 10;
export const MAX_ROWS = 500;
export const SQL_TIMEOUT_MS = 20000;

const TABLE_RE = /^[a-z_][a-z0-9_]{0,62}\.[a-z_][a-z0-9_]{0,62}$/;
const HAN = /\p{Script=Han}/u;

/** The configured table, or null when it is not a plain namespace.table name. */
export function tableName(env) {
    const t = String((env && env.COVERAGE_ARCHIVE_TABLE) || 'prvail.coverage').trim();
    return TABLE_RE.test(t) ? t : null;
}

/** A term as the query compares it: lower case, every run of anything that is not a letter, digit or mark turned into one space. */
export const normalizeTerm = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();

/** A SQL string literal. normalizeTerm() has already removed quotes; doubling them is a second guard. Control characters are dropped. */
export const sqlString = (s) => `'${String(s).replace(/[\u0000-\u001f\u007f]/g, '').replace(/'/g, "''")}'`;

const ymRe = /^(\d{4})-(0[1-9]|1[0-2])$/;
const yRe = /^\d{4}$/;
const ymIndex = (y, m) => y * 12 + (m - 1);
const ymOf = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const monthStart = (i) => Math.floor(Date.UTC(Math.floor(i / 12), i % 12, 1) / 1000);

/**
 * The period to chart. `granularity` is year or month; `from` and `to` are YYYY (years) or YYYY-MM (months), both included.
 * Defaults: the last 5 years, or the last 24 months, up to now. Returns { granularity, from, to, sinceTs, untilTs, periods } or { error }.
 */
export function parsePeriod(params, now = Math.floor(Date.now() / 1000)) {
    const granularity = params.get('granularity') || 'year';
    if (!(granularity in GRANULARITIES)) return { error: 'Choose year or month.' };
    const today = new Date(now * 1000);
    const thisYear = today.getUTCFullYear(), thisMonth = ymIndex(thisYear, today.getUTCMonth() + 1);
    const fromRaw = params.get('from'), toRaw = params.get('to');

    if (granularity === 'year') {
        if (fromRaw && !yRe.test(fromRaw)) return { error: 'The start year must look like 2024.' };
        if (toRaw && !yRe.test(toRaw)) return { error: 'The end year must look like 2026.' };
        const to = toRaw ? Number(toRaw) : thisYear;
        const from = fromRaw ? Number(fromRaw) : to - (DEFAULT_YEARS - 1);
        if (from < FIRST_YEAR) return { error: `The start year cannot be before ${FIRST_YEAR}.` };
        if (to > thisYear) return { error: 'The end year cannot be in the future.' };
        if (from > to) return { error: 'The start year must be on or before the end year.' };
        if (to - from + 1 > MAX_YEARS) return { error: `Choose at most ${MAX_YEARS} years.` };
        const periods = [];
        for (let y = from; y <= to; y++) periods.push(String(y));
        return { granularity, from: String(from), to: String(to), sinceTs: Math.floor(Date.UTC(from, 0, 1) / 1000), untilTs: Math.floor(Date.UTC(to + 1, 0, 1) / 1000), periods };
    }

    const parse = (v) => { const m = ymRe.exec(v); return m ? ymIndex(Number(m[1]), Number(m[2])) : null; };
    if (fromRaw && parse(fromRaw) === null) return { error: 'The start month must look like 2025-01.' };
    if (toRaw && parse(toRaw) === null) return { error: 'The end month must look like 2026-06.' };
    const to = toRaw ? parse(toRaw) : thisMonth;
    const from = fromRaw ? parse(fromRaw) : to - (DEFAULT_MONTHS - 1);
    if (from < ymIndex(FIRST_YEAR, 1)) return { error: `The start month cannot be before ${FIRST_YEAR}-01.` };
    if (to > thisMonth) return { error: 'The end month cannot be in the future.' };
    if (from > to) return { error: 'The start month must be on or before the end month.' };
    if (to - from + 1 > MAX_MONTHS) return { error: `Choose at most ${MAX_MONTHS} months.` };
    const periods = [];
    for (let i = from; i <= to; i++) periods.push(ymOf(i));
    return { granularity, from: ymOf(from), to: ymOf(to), sinceTs: monthStart(from), untilTs: monthStart(to + 1), periods };
}

/** The search groups for a watchlist (already combined with the client name): the client, what cancels it, and each competitor. */
export function termGroups(wl) {
    const clean = (list) => [...new Set((list || []).map(normalizeTerm).filter((t) => t.length >= 2))];
    const groups = {
        include: clean(wl.include),
        exclude: clean(wl.exclude),
        competitors: (wl.competitors || []).map((c) => ({ name: String(c.name), terms: clean(c.terms) })).filter((c) => c.terms.length),
    };
    const total = groups.include.length + groups.exclude.length + groups.competitors.reduce((n, c) => n + c.terms.length, 0);
    if (total > MAX_TERMS) return { error: `This watchlist has too many terms for the archive (${total}; at most ${MAX_TERMS}).` };
    if (!groups.include.length) return { error: 'The watchlist has no usable brand terms.' };
    return groups;
}

// Whole-word match on the normalised headline column `t` (which is padded with a space at each end). Chinese has no spaces: substring.
const termMatch = (term) => (HAN.test(term) ? `strpos(t, ${sqlString(term)}) > 0` : `strpos(t, ${sqlString(' ' + term + ' ')}) > 0`);
const anyOf = (terms) => (terms.length ? `(${terms.map(termMatch).join(' OR ')})` : 'FALSE');

/** The base rows: one period's archive, with the headline normalised the same way normalizeTerm() treats terms. */
function baseCte(table, p, groups) {
    const all = [...groups.include, ...groups.competitors.flatMap((c) => c.terms)];
    return `WITH n AS (SELECT id, sentiment, source, ${GRANULARITIES[p.granularity]} AS period, ` +
        `concat(' ', regexp_replace(lower(title), '[^\\p{L}\\p{N}\\p{M}]+', ' ', 'g'), ' ') AS t ` +
        `FROM ${table} WHERE published_at >= ${Math.trunc(p.sinceTs)} AND published_at < ${Math.trunc(p.untilTs)}), ` +
        `m AS (SELECT * FROM n WHERE ${anyOf(all)})`;
}

/** The two queries: per-period counts (mentions, sentiment, each competitor) and the client's top outlets. */
export function buildQueries(table, p, groups) {
    if (!TABLE_RE.test(table)) throw new Error('bad table name');
    if (!(p.granularity in GRANULARITIES)) throw new Error('bad granularity');
    const own = groups.exclude.length ? `(${anyOf(groups.include)} AND NOT ${anyOf(groups.exclude)})` : anyOf(groups.include);
    const count = (cond) => `COUNT(DISTINCT CASE WHEN ${cond} THEN id END)`;
    const cols = [
        `${count(own)} AS mentions`,
        `${count(`${own} AND sentiment = 'Positive'`)} AS positive`,
        `${count(`${own} AND sentiment = 'Neutral'`)} AS neutral`,
        `${count(`${own} AND sentiment = 'Negative'`)} AS negative`,
        ...groups.competitors.map((c, i) => `${count(anyOf(c.terms))} AS comp_${i}`),
    ];
    const series = `${baseCte(table, p, groups)} SELECT period, ${cols.join(', ')} FROM m GROUP BY period ORDER BY period LIMIT ${MAX_ROWS}`;
    const outlets = `${baseCte(table, p, groups)} SELECT source, COUNT(DISTINCT id) AS n FROM m WHERE ${own} AND source IS NOT NULL GROUP BY source ORDER BY n DESC LIMIT ${TOP_OUTLETS}`;
    return { series, outlets };
}

/** Runs one query on the Basin SQL REST API. Returns the rows, or throws with a short message. */
export async function runSql(env, query, { fetchFn = fetch, timeoutMs = SQL_TIMEOUT_MS } = {}) {
    const account = String(env.BASIN_ACCOUNT_ID), bucket = String(env.BASIN_BUCKET);
    if (!/^[a-f0-9]{32}$/i.test(account) || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('The archive account or bucket is not set correctly.');
    const url = `https://api.sql.cloudflarestorage.com/api/v1/accounts/${account}/basin-sql/query/${bucket}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res;
    try {
        res = await fetchFn(url, { method: 'POST', signal: ctrl.signal, headers: { Authorization: `Bearer ${env.BASIN_SQL_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
    } finally { clearTimeout(timer); }
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.success === false || !body.result) {
        const msg = body && body.errors && body.errors[0] ? `${body.errors[0].code || ''} ${body.errors[0].message || ''}`.trim() : `HTTP ${res.status}`;
        throw new Error(`Basin SQL: ${msg.slice(0, 200)}`);
    }
    return Array.isArray(body.result.rows) ? body.result.rows.slice(0, MAX_ROWS) : [];
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Turns the two replies into the shape the screen charts: one point per period (zeros where there was nothing), plus top outlets. */
export function shapeResult(p, groups, seriesRows, outletRows, clientName) {
    const byPeriod = new Map(seriesRows.map((r) => [String(r.period), r]));
    const series = p.periods.map((period) => {
        const r = byPeriod.get(period) || {};
        const mentions = num(r.mentions), positive = num(r.positive), neutral = num(r.neutral), negative = num(r.negative);
        const tagged = positive + neutral + negative;
        const competitors = groups.competitors.map((c, i) => ({ name: c.name, mentions: num(r[`comp_${i}`]) }));
        const voice = mentions + competitors.reduce((n, c) => n + c.mentions, 0);
        return {
            period, mentions,
            sentiment: { positive, neutral, negative },
            netSentiment: tagged ? Math.round(((positive - negative) / tagged) * 100) : null,
            competitors,
            shareOfVoice: groups.competitors.length && voice ? Math.round((mentions / voice) * 1000) / 10 : null,
        };
    });
    const totals = series.reduce((t, s) => ({ mentions: t.mentions + s.mentions, positive: t.positive + s.sentiment.positive, neutral: t.neutral + s.sentiment.neutral, negative: t.negative + s.sentiment.negative }), { mentions: 0, positive: 0, neutral: 0, negative: 0 });
    return {
        granularity: p.granularity, from: p.from, to: p.to,
        client: clientName,
        competitors: groups.competitors.map((c) => c.name),
        series,
        totals,
        topOutlets: outletRows.slice(0, TOP_OUTLETS).map((r) => ({ source: String(r.source ?? '').slice(0, 200), mentions: num(r.n) })),
    };
}
