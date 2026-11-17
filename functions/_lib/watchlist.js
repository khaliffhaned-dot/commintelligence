// Client watchlists: validation, matching and the numbers shown on the Client Coverage screen.
//
// A watchlist is { include: string[], exclude: string[], competitors: [{ name, terms: string[] }] }.
//   include      brand names and aliases: a story is a mention when any of them appears
//   exclude      words that cancel a match ("Bank Islam" is not "Islamic bank news"): a story containing one is not a mention
//   competitors  other brands to compare share of voice against
// Matching is on whole words, case-insensitive, over the headline (news) or the text (social posts). It cannot see article
// bodies: the feeds only give headlines, so a brand named only in the body text is missed.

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

/** One regex for a group of terms: whole-word where the script uses spaces; plain substring for Chinese, which has none. */
function groupRegex(terms) {
    if (!terms.length) return null;
    const parts = terms.map((t) => HAN.test(t) ? escapeRe(t) : `(?<![\\p{L}\\p{N}])${escapeRe(t)}(?![\\p{L}\\p{N}])`);
    return new RegExp(parts.join('|'), 'iu');
}

export function compile(wl) {
    return {
        include: groupRegex(wl.include),
        exclude: groupRegex(wl.exclude || []),
        competitors: (wl.competitors || []).map((c) => ({ name: c.name, re: groupRegex(c.terms) })),
    };
}

/** A cheap SQL pre-filter (substring, case-insensitive for ASCII) so the exact word matching only runs on likely rows. */
function prefilter(column, wl) {
    const terms = [...wl.include, ...(wl.competitors || []).flatMap((c) => c.terms)];
    const args = terms.map((t) => `%${t.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`);
    return { clause: `(${terms.map(() => `LOWER(${column}) LIKE ? ESCAPE '\\'`).join(' OR ')})`, args };
}

/** Candidate stored items for a watchlist in a window: [{ kind, id, title, url, source, publishedAt, sentiment }]. */
export async function fetchCandidates(db, wl, sinceTs) {
    const n = prefilter('title', wl), s = prefilter('text', wl);
    const [news, social] = await Promise.all([
        db.prepare(`SELECT id, title, url, source, published_at AS publishedAt, sentiment FROM items WHERE published_at >= ? AND ${n.clause} ORDER BY published_at DESC LIMIT ?`).bind(sinceTs, ...n.args, MAX_CANDIDATES).all().then((r) => r.results.map((x) => ({ ...x, kind: 'news' }))),
        db.prepare(`SELECT id, text AS title, url, COALESCE(label, channel) AS source, published_at AS publishedAt, sentiment FROM social_posts WHERE published_at >= ? AND ${s.clause} ORDER BY published_at DESC LIMIT ?`).bind(sinceTs, ...s.args, MAX_CANDIDATES).all().then((r) => r.results.map((x) => ({ ...x, kind: 'social' }))),
    ]);
    return [...news, ...social].sort((a, b) => b.publishedAt - a.publishedAt);
}

const dayKey = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);

/** Turns candidate rows into everything the screen needs. `now` is injectable for tests. */
export function analyze(rows, wl, { days = 30, now = Math.floor(Date.now() / 1000), latest = 50 } = {}) {
    const c = compile(wl);
    const mentions = [];
    const compCounts = (c.competitors || []).map((x) => ({ name: x.name, mentions: 0 }));
    for (const r of rows) {
        const own = c.include && c.include.test(r.title) && !(c.exclude && c.exclude.test(r.title));
        if (own) { const m = c.include.exec(r.title); mentions.push({ ...r, matchedTerm: m ? m[0] : null }); }
        c.competitors.forEach((x, i) => { if (x.re && x.re.test(r.title)) compCounts[i].mentions++; });
    }
    const sentiment = { Positive: 0, Neutral: 0, Negative: 0, Untagged: 0 };
    const bySource = new Map(), perDay = new Map();
    for (const m of mentions) {
        sentiment[sentiment[m.sentiment] !== undefined && m.sentiment !== 'Untagged' ? m.sentiment : 'Untagged']++;
        bySource.set(m.source, (bySource.get(m.source) || 0) + 1);
        const d = dayKey(m.publishedAt); perDay.set(d, (perDay.get(d) || 0) + 1);
    }
    const tagged = sentiment.Positive + sentiment.Neutral + sentiment.Negative;
    const byDay = [];
    for (let i = days - 1; i >= 0; i--) { const d = dayKey(now - i * 86400); byDay.push({ day: d, n: perDay.get(d) || 0 }); }
    const voice = [{ name: 'This client', mentions: mentions.length, isClient: true }, ...compCounts.map((x) => ({ ...x, isClient: false }))];
    const total = voice.reduce((s, v) => s + v.mentions, 0);
    return {
        mentions: mentions.length,
        news: mentions.filter((m) => m.kind === 'news').length,
        social: mentions.filter((m) => m.kind === 'social').length,
        sentiment, tagged,
        netSentiment: tagged ? Math.round(((sentiment.Positive - sentiment.Negative) / tagged) * 100) : null,
        byDay,
        topSources: [...bySource.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([source, n]) => ({ source, n })),
        shareOfVoice: voice.map((v) => ({ ...v, share: total ? Math.round((v.mentions / total) * 1000) / 10 : null })),
        latest: mentions.slice(0, latest).map((m) => ({ kind: m.kind, title: m.title.slice(0, 300), url: m.url, source: m.source, publishedAt: m.publishedAt, sentiment: m.sentiment || null, matchedTerm: m.matchedTerm })),
    };
}

export function parseStored(text) {
    if (!text) return null;
    try { const v = normalizeWatchlist(JSON.parse(text)); return v.value || null; } catch { return null; }
}
