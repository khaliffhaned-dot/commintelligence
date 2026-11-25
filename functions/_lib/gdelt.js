// History backfill from GDELT (https://www.gdeltproject.org), a free public archive of news from around the world.
// The RSS feeds only give the latest headlines, so this is how a client's older coverage is found: all of it, back to the start of the archive.
// GDELT asks for at most one request every 5 seconds; the browser paces the steps, and the server enforces a minimum gap.
//
// What it gives: headline, link, outlet domain and the date GDELT first saw the article (close to the publication date,
// not always identical). It matches on article text, but only the headline is stored, so a headline that does not name the
// brand is dropped (the same rule the rest of the app uses).

export const GDELT_URL = 'https://api.gdeltproject.org/api/v2/doc/doc';
export const MIN_GAP_SECONDS = 8;
export const RATE_LIMIT_BACKOFF_SECONDS = 15; // the archive sometimes refuses a request even when we have waited
export const MAX_RECORDS = 250;
export const HISTORY_YEARS = 3; // what "years" means when a caller asks for a fixed number of years
// GDELT's article archive begins on 19 February 2015: "all time" starts there, so no window is asked for before it exists.
export const HISTORY_START = Date.UTC(2015, 1, 19);

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d, endOfDay = false) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${endOfDay ? '235959' : '000000'}`;

/** Calendar quarters from the one containing the start (all time by default, or now minus `years`) up to the current one, newest first. */
export function quarterWindows(now = new Date(), years) {
    const start = years === undefined ? new Date(HISTORY_START) : new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate()));
    let y = start.getUTCFullYear(), q = Math.floor(start.getUTCMonth() / 3);
    const out = [];
    for (;;) {
        const from = new Date(Date.UTC(y, q * 3, 1));
        const to = new Date(Date.UTC(y, q * 3 + 3, 0)); // last day of the quarter
        const effectiveFrom = from < start ? start : from;
        const effectiveTo = to > now ? now : to;
        out.push({ index: out.length, label: `Q${q + 1} ${y}`, from: stamp(effectiveFrom), to: stamp(effectiveTo, true), fromTs: Math.floor(effectiveFrom.getTime() / 1000) });
        if (to >= now) break;
        q++; if (q > 3) { q = 0; y++; }
    }
    return out.reverse().map((w, i) => ({ ...w, index: i }));
}

/** GDELT query: any of the brand names (phrases of 3+ characters, at most 5), from Malaysian outlets. */
export function buildQuery(terms) {
    const usable = [...new Set(terms.map((t) => String(t).replace(/["()]/g, ' ').replace(/\s+/g, ' ').trim()).filter((t) => t.length >= 3))].slice(0, 5);
    if (!usable.length) return null;
    const names = usable.map((t) => `"${t}"`).join(' OR ');
    return `${usable.length > 1 ? `(${names})` : names} sourcecountry:MY`;
}

const parseSeen = (s) => {
    const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(String(s || ''));
    return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) / 1000) : null;
};
const cleanDomain = (d) => String(d || '').toLowerCase().replace(/^www\./, '').slice(0, 80) || 'Unknown';

/** One window of one query. Returns { articles } or { error, retry }. */
export async function fetchGdelt(query, window, fetchImpl = fetch) {
    const qs = new URLSearchParams({ query, mode: 'artlist', maxrecords: String(MAX_RECORDS), format: 'json', sort: 'datedesc', startdatetime: window.from, enddatetime: window.to });
    let res;
    let text;
    try {
        // A stuck request must not hold the step open: give up after 40 seconds (it is often slow) and let the caller retry.
        res = await fetchImpl(`${GDELT_URL}?${qs}`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MalaysiaIntel/1.0)' }, signal: AbortSignal.timeout(40000) });
        text = await res.text();
    } catch { return { error: 'The history source could not be reached.', retry: true }; }
    let body;
    try { body = JSON.parse(text); }
    catch {
        // GDELT answers rate limits and bad queries in plain text rather than JSON.
        return /limit requests|one every/i.test(text) ? { error: 'The history source asked us to slow down.', retry: true } : { error: 'The history source sent a reply we could not read.', retry: !res.ok || /timeout|overload/i.test(text) };
    }
    const raw = Array.isArray(body.articles) ? body.articles : [];
    const articles = [];
    for (const a of raw) {
        const publishedAt = parseSeen(a.seendate);
        const title = String(a.title || '').replace(/\s+/g, ' ').trim();
        let url = String(a.url || '');
        if (!title || !publishedAt || !/^https?:\/\//i.test(url)) continue;
        articles.push({ title: title.slice(0, 300), url: url.slice(0, 1000), source: cleanDomain(a.domain), publishedAt, language: a.language || null });
    }
    return { articles, rawCount: raw.length, capped: raw.length >= MAX_RECORDS };
}
