// Client watchlists: validation, matching and the numbers shown on the Client Coverage screen.
//
// A watchlist is { include: string[], exclude: string[], competitors: [{ name, terms: string[] }] }.
//   include      brand names and aliases: a story is a mention when any of them appears
//   exclude      words that cancel a match ("Bank Islam" is not "Islamic bank news"): a story containing one is not a mention
//   competitors  other brands to compare share of voice against
// Matching is on whole words, case-insensitive, over the headline (news) or the text (social posts). It cannot see article
// bodies: the feeds only give headlines, so a brand named only in the body text is missed.

import { containsAny } from './sqltext.js';

export const LIMITS = { include: 20, exclude: 10, competitors: 5, competitorTerms: 5, termMin: 2, termMax: 60, nameMax: 60 };
const MAX_CANDIDATES = 5000; // rows examined per source in one request

const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function cleanTerms(list, max, label) {
    if (list === undefined || list === null) return { terms: [] };
    if (!Array.isArray(list)) return { error: `${label} must be a list.` };
    const seen = new Set(), terms = [];
    for (const raw of list) {
        const t = collapse(raw);
        if (!t) continue;
        if (t.length < LIMITS.termMin || t.length > LIMITS.termMax) return { error: `Each ${label} term must be ${LIMITS.termMin}-${LIMITS.termMax} characters ("${t.slice(0, 20)}").` };
        const k = t.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k); terms.push(t);
    }
    if (terms.length > max) return { error: `Use at most ${max} ${label} terms.` };
    return { terms };
}

/** Checks and tidies a watchlist from the browser. Returns { value } (null clears it) or { error }. */
export function normalizeWatchlist(input) {
    if (input === null) return { value: null };
    if (typeof input !== 'object' || Array.isArray(input)) return { error: 'The watchlist is not valid.' };
    const inc = cleanTerms(input.include, LIMITS.include, 'brand');
    if (inc.error) return inc;
    if (!inc.terms.length) return { error: 'Add at least one brand name or alias to look for.' };
    const exc = cleanTerms(input.exclude, LIMITS.exclude, 'exclusion');
    if (exc.error) return exc;
    const rawComps = input.competitors === undefined || input.competitors === null ? [] : input.competitors;
    if (!Array.isArray(rawComps)) return { error: 'Competitors must be a list.' };
    if (rawComps.length > LIMITS.competitors) return { error: `Compare against at most ${LIMITS.competitors} competitors.` };
    const competitors = [], names = new Set();
    for (const c of rawComps) {
        const name = collapse(c && c.name);
        if (!name) continue;
        if (name.length > LIMITS.nameMax) return { error: 'A competitor name is too long.' };
        if (names.has(name.toLowerCase())) continue;
        names.add(name.toLowerCase());
        const t = cleanTerms(c.terms && c.terms.length ? c.terms : [name], LIMITS.competitorTerms, `"${name}"`);
        if (t.error) return t;
        competitors.push({ name, terms: t.terms });
    }
    return { value: { include: inc.terms, exclude: exc.terms, competitors } };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const HAN = /\p{Script=Han}/u;

/**
 * One regex for a group of terms: whole-word where the script uses spaces; plain substring for Chinese, which has none.
 * Combining marks (the vowel signs of Tamil, accents written as separate characters) count as part of a word, so a term never matches halfway through one.
 */
function groupRegex(terms) {
    if (!terms.length) return null;
    const parts = terms.map((t) => HAN.test(t) ? escapeRe(t) : `(?<![\\p{L}\\p{N}\\p{M}])${escapeRe(t)}(?![\\p{L}\\p{N}\\p{M}])`);
    return new RegExp(parts.join('|'), 'iu');
}

export function compile(wl) {
    return {
        include: groupRegex(wl.include),
        exclude: groupRegex(wl.exclude || []),
        competitors: (wl.competitors || []).map((c) => ({ name: c.name, re: groupRegex(c.terms) })),
    };
}

/**
 * A cheap SQL pre-filter (substring, case-insensitive for ASCII) so the exact word matching only runs on likely rows.
 * Uses INSTR, not LIKE: Cloudflare D1 rejects LIKE patterns over 50 bytes, and watchlist terms can be 60 characters.
 */
function prefilter(column, wl) {
    return containsAny(column, [...wl.include, ...(wl.competitors || []).flatMap((c) => c.terms)]);
}

/** Joins that apply this organisation's reviewed tags (see tag_reviews) over the AI's tags, for one source table. */
const reviewJoins = (alias, kind) => ['sentiment', 'sector', 'audience'].map((f) =>
    `LEFT JOIN tag_reviews r_${f} ON r_${f}.org_id = ? AND r_${f}.item_kind = '${kind}' AND r_${f}.item_id = ${alias}.id AND r_${f}.field = '${f}'`).join(' ');
const reviewedCols = (alias) => `COALESCE(r_sentiment.reviewer_value, ${alias}.sentiment) AS sentiment, ${alias}.sentiment AS aiSentiment, (r_sentiment.reviewer_value IS NOT NULL) AS reviewed,
    COALESCE(r_sector.reviewer_value, ${alias}.sector) AS sector, COALESCE(r_audience.reviewer_value, ${alias}.audience) AS audience, ${alias}.risk AS risk, ${alias}.risk_conf AS riskConf`;

/**
 * Candidate stored items for a watchlist in a window. Tags are the AI's, except where this organisation has reviewed and
 * corrected them: the organisation's own correction wins in its own numbers (and never changes another organisation's).
 * Returns [{ kind, id, title, url, source, publishedAt, sentiment, aiSentiment, reviewed, sector, audience }].
 */
/**
 * The two queries (stored news, stored social posts) that find candidate stories for a watchlist in a window, ready to run. Kept apart from
 * running them so many clients' queries can be sent to the database together in one batch (see _lib/portfolio.js).
 */
export function candidateStatements(db, wl, sinceTs, orgId, untilTs = null) {
    const n = prefilter('i.title', wl), s = prefilter('p.text', wl);
    const until = untilTs ?? 9999999999; // exclusive end of the period; none means "up to now"
    return [
        db.prepare(`SELECT i.id, i.title, i.url, i.source, i.published_at AS publishedAt, ${reviewedCols('i')} FROM items i ${reviewJoins('i', 'news')} WHERE i.published_at >= ? AND i.published_at < ? AND ${n.clause} ORDER BY i.published_at DESC LIMIT ?`)
            .bind(orgId, orgId, orgId, sinceTs, until, ...n.args, MAX_CANDIDATES),
        db.prepare(`SELECT p.id, p.text AS title, p.url, COALESCE(p.label, p.channel) AS source, p.published_at AS publishedAt, ${reviewedCols('p')} FROM social_posts p ${reviewJoins('p', 'social')} WHERE p.published_at >= ? AND p.published_at < ? AND ${s.clause} ORDER BY p.published_at DESC LIMIT ?`)
            .bind(orgId, orgId, orgId, sinceTs, until, ...s.args, MAX_CANDIDATES),
    ];
}

/** Turns the rows the two queries returned into candidate stories, newest first, with the row-cap bookkeeping below. */
export function shapeCandidates(newsResults, socialResults) {
    const news = newsResults.map((x) => ({ ...x, kind: 'news', reviewed: !!x.reviewed }));
    const social = socialResults.map((x) => ({ ...x, kind: 'social', reviewed: !!x.reviewed }));
    let rows = [...news, ...social].sort((a, b) => b.publishedAt - a.publishedAt);
    // The newest MAX_CANDIDATES rows per source are examined. If a source hit that cap, its older rows in the period were not looked at, and
    // callers must say so instead of presenting a partial list as complete. The period really covered is only as far back as the source that
    // was cut reaches (the more recent of the cut sources' oldest rows). Older rows from a source that was NOT cut are left out, so every
    // number on the screen describes the same stretch of time and "covered back to" tells the truth.
    const cut = [news, social].filter((l) => l.length >= MAX_CANDIDATES).map((l) => Math.min(...l.map((x) => x.publishedAt)));
    const coveredFrom = cut.length ? Math.max(...cut) : null;
    if (coveredFrom !== null) rows = rows.filter((r) => r.publishedAt >= coveredFrom);
    rows.truncated = coveredFrom !== null;
    rows.coveredFrom = coveredFrom;
    return rows;
}

export async function fetchCandidates(db, wl, sinceTs, orgId, untilTs = null) {
    const [ns, ss] = candidateStatements(db, wl, sinceTs, orgId, untilTs);
    const [news, social] = await Promise.all([ns.all(), ss.all()]);
    return shapeCandidates(news.results, social.results);
}

const dayKey = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);

// Footer and page-title text that is never a brand name (kept in step with BOILERPLATE in site.js, which stops it being suggested).
const BOILERPLATE_TERM = /\ball\s+rights?\s+reserved\b|©|&(?:#\d+|#x[0-9a-f]+|[a-z]{2,8});|\bcopyright\b|\bofficial\s+(?:web)?site\b|\bprivacy\s+(?:policy|notice)\b|\bterms\s+(?:of|and|&)\s+(?:use|service|conditions)\b|\bcookies?\b/i;
const wordsOf = (s) => String(s).toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);

/**
 * Whether a brand term is likely to hurt matching, so the screen can say so instead of just showing zero.
 *   boilerplate  looks like website footer or page-title text, not a name
 *   broad        one word that also sits inside another, fuller term ("Practitioners" next to "PRactitioners Malaysia"),
 *                so it matches unrelated stories (medical practitioners) and adds nothing the full name does not
 * Returns null for a term that looks fine. Advisory only: nothing is removed without the person choosing to.
 */
export function termQuality(term, allTerms = []) {
    const t = collapse(term);
    if (BOILERPLATE_TERM.test(t)) return { kind: 'boilerplate', note: 'Looks like website footer or title text, not a name.' };
    const w = wordsOf(t);
    if (w.length === 1 && !HAN.test(t)) {
        const fuller = allTerms.map(collapse).find((o) => o.toLowerCase() !== t.toLowerCase() && wordsOf(o).length > 1 && wordsOf(o).includes(w[0]));
        if (fuller) return { kind: 'broad', note: `One word that also sits in “${fuller}”. It may match unrelated stories.` };
    }
    return null;
}

/**
 * One row per brand term: how many of the period's mentions it matches, whether it was saved by a person (as opposed to added from the
 * client's own name), and a quality warning if it looks wrong. A term with no matches is shown as such, which is how a person finds the
 * one that is not working.
 */
export function termReport(mentions, include, stored = []) {
    const own = new Set(stored.map((t) => collapse(t).toLowerCase()));
    return include.map((term) => {
        const re = groupRegex([term]);
        return {
            term,
            mentions: re ? mentions.reduce((n, m) => n + (re.test(m.title) ? 1 : 0), 0) : 0,
            stored: own.has(collapse(term).toLowerCase()),
            warning: termQuality(term, include),
        };
    });
}

/** Which candidate rows are mentions of the client, and how many rows mention each competitor. */
export function findMentions(rows, wl) {
    const c = compile(wl);
    const mentions = [];
    const competitors = (c.competitors || []).map((x) => ({ name: x.name, mentions: 0 }));
    for (const r of rows) {
        const own = c.include && c.include.test(r.title) && !(c.exclude && c.exclude.test(r.title));
        if (own) { const m = c.include.exec(r.title); mentions.push({ ...r, matchedTerm: m ? m[0] : null }); }
        c.competitors.forEach((x, i) => { if (x.re && x.re.test(r.title)) competitors[i].mentions++; });
    }
    return { mentions, competitors };
}

/** Just the counts needed to compare one period with another: mentions, sentiment, and each competitor's mentions. */
export function summarize(rows, wl) {
    const { mentions, competitors } = findMentions(rows, wl);
    const t = { Positive: 0, Neutral: 0, Negative: 0 };
    for (const m of mentions) if (t[m.sentiment] !== undefined) t[m.sentiment]++;
    const tagged = t.Positive + t.Neutral + t.Negative;
    return { mentions: mentions.length, positive: t.Positive, neutral: t.Neutral, negative: t.Negative, tagged, netSentiment: tagged ? Math.round(((t.Positive - t.Negative) / tagged) * 100) : null, competitors };
}

/** Turns candidate rows into everything the screen needs. `now` is injectable for tests. */
export function analyze(rows, wl, { days = 30, now = Math.floor(Date.now() / 1000), latest = 50, windowStart, windowEnd, storedTerms = wl.include } = {}) {
    const { mentions, competitors: compCounts } = findMentions(rows, wl);
    const sentiment = { Positive: 0, Neutral: 0, Negative: 0, Untagged: 0 };
    const bySource = new Map(), perDay = new Map(), audiences = new Map();
    for (const m of mentions) {
        const label = sentiment[m.sentiment] !== undefined && m.sentiment !== 'Untagged' ? m.sentiment : 'Untagged';
        sentiment[label]++;
        bySource.set(m.source, (bySource.get(m.source) || 0) + 1);
        const d = dayKey(m.publishedAt); perDay.set(d, (perDay.get(d) || 0) + 1);
        if (m.audience) { const a = audiences.get(m.audience) || { audience: m.audience, articles: 0, pos: 0, neg: 0 }; a.articles++; if (label === 'Positive') a.pos++; if (label === 'Negative') a.neg++; audiences.set(m.audience, a); }
    }
    const tagged = sentiment.Positive + sentiment.Neutral + sentiment.Negative;
    // Up to 120 days: one bar per day. Longer periods (up to three years): one bar per calendar month, so the chart stays readable.
    const custom = windowStart !== undefined;
    const startTs = custom ? windowStart : now - (days - 1) * 86400;
    const endTs = custom ? windowEnd : now;
    const allTime = !custom && days >= ALL_TIME_DAYS;
    const spanDays = custom ? Math.max(1, Math.ceil((endTs - startTs) / 86400)) : days;
    const granularity = spanDays > 120 ? 'month' : 'day';
    const byDay = [];
    if (granularity === 'day') {
        for (let t = startTs, guard = 0; dayKey(t) <= dayKey(endTs) && guard < 400; t += 86400, guard++) { const d = dayKey(t); byDay.push({ day: d, n: perDay.get(d) || 0 }); }
    } else {
        const perMonth = new Map();
        for (const [d, n] of perDay) perMonth.set(d.slice(0, 7), (perMonth.get(d.slice(0, 7)) || 0) + n);
        const oldest = mentions.length ? Math.min(...mentions.map((m) => m.publishedAt)) : now;
        const first = new Date((allTime ? oldest : startTs) * 1000), last = new Date(endTs * 1000);
        for (let y = first.getUTCFullYear(), m = first.getUTCMonth(); y < last.getUTCFullYear() || (y === last.getUTCFullYear() && m <= last.getUTCMonth()); m++) {
            if (m > 11) { m = 0; y++; }
            const k = y + '-' + String(m + 1).padStart(2, '0');
            byDay.push({ day: k, n: perMonth.get(k) || 0 });
        }
    }
    const voice = [{ name: 'This client', mentions: mentions.length, isClient: true }, ...compCounts.map((x) => ({ ...x, isClient: false }))];
    const total = voice.reduce((s, v) => s + v.mentions, 0);
    return {
        mentions: mentions.length,
        news: mentions.filter((m) => m.kind === 'news').length,
        social: mentions.filter((m) => m.kind === 'social').length,
        sentiment, tagged,
        reviewed: mentions.filter((m) => m.reviewed).length,
        netSentiment: tagged ? Math.round(((sentiment.Positive - sentiment.Negative) / tagged) * 100) : null,
        byDay, granularity,
        terms: termReport(mentions, wl.include, storedTerms),
        truncated: !!rows.truncated,
        coveredFrom: rows.truncated ? (rows.coveredFrom ?? (rows.length ? rows[rows.length - 1].publishedAt : null)) : null,
        byAudience: [...audiences.values()].map((a) => ({ audience: a.audience, articles: a.articles, netSentiment: Math.round(((a.pos - a.neg) / a.articles) * 100) })).sort((a, b) => b.articles - a.articles),
        topSources: [...bySource.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([source, n]) => ({ source, n })),
        shareOfVoice: voice.map((v) => ({ ...v, share: total ? Math.round((v.mentions / total) * 1000) / 10 : null })),
        latest: mentions.slice(0, latest).map((m) => ({ kind: m.kind, id: m.id, title: m.title.slice(0, 300), url: m.url, source: m.source, publishedAt: m.publishedAt, sentiment: m.sentiment || null, aiSentiment: m.aiSentiment || null, reviewed: !!m.reviewed, matchedTerm: m.matchedTerm })),
    };
}

/** One mention as the screen shows it. */
export const mentionItem = (m) => ({ kind: m.kind, id: m.id, title: m.title.slice(0, 300), url: m.url, source: m.source, publishedAt: m.publishedAt, sentiment: m.sentiment || null, aiSentiment: m.aiSentiment || null, reviewed: !!m.reviewed, matchedTerm: m.matchedTerm });

/** A page of the client's mentions in the period, newest first. `total` is every mention found, not just this page. */
export function mentionsPage(rows, wl, { offset = 0, limit = 25 } = {}) {
    const { mentions } = findMentions(rows, wl);
    return { items: mentions.slice(offset, offset + limit).map(mentionItem), total: mentions.length, truncated: !!rows.truncated };
}

export const ALL_TIME_DAYS = 36500; // "all time": no start date, charted by month from the first mention

/**
 * The watchlist used for matching: the saved one plus the client's own name, so every story that names the client is found even
 * if the saved brand terms leave the name out, and so a client with no watchlist yet still shows coverage.
 */
export function withClientName(wl, name) {
    const base = wl || { include: [], exclude: [], competitors: [] };
    const full = collapse(name);
    // Headlines usually drop the country and the company form: "Public Relations Practitioners Society of Malaysia" is written
    // "Public Relations Practitioners Society". Search both, but only when what is left is still specific (three or more words).
    const short = full.replace(/\s+(of\s+Malaysia|Malaysia|Berhad|Bhd\.?|Sdn\.?\s*Bhd\.?)$/i, '').trim();
    const have = new Set(base.include.map((t) => t.toLowerCase()));
    // A long name with a bracketed short form, such as "Public Relations Practitioners Society of Malaysia (PRactitioners)", is searched as the
    // name without the brackets and as the short form on its own, so a name over the length limit still gives the client something to find.
    const bracket = full.match(/^(.*?)\s*[(\[]([^)\]]{2,40})[)\]]\s*$/);
    const plain = bracket ? bracket[1].trim() : '';
    const abbr = bracket ? bracket[2].trim() : '';
    const plainShort = plain.replace(/\s+(of\s+Malaysia|Malaysia|Berhad|Bhd\.?|Sdn\.?\s*Bhd\.?)$/i, '').trim();
    const extra = [full, short.split(' ').length >= 3 ? short : '', plain, plainShort.split(' ').length >= 3 ? plainShort : '', abbr].filter((t) => t.length >= LIMITS.termMin && t.length <= LIMITS.termMax && !have.has(t.toLowerCase()));
    return extra.length ? { ...base, include: [...new Set(extra), ...base.include] } : base;
}

export function parseStored(text) {
    if (!text) return null;
    try { const v = normalizeWatchlist(JSON.parse(text)); return v.value || null; } catch { return null; }
}
