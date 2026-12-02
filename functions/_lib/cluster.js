// Groups near-identical headlines (the same wire story run by several outlets, or one publisher group's sister titles) into one
// entry, so a feed shows the story once with "also in: ..." instead of five times. Pure functions, no database.
//
// Two headlines are the same story when their significant words overlap strongly (Jaccard similarity) and they were published
// within two days of each other. Matching is on words, not on exact text, so punctuation, capitals, accents and a trailing
// outlet name do not matter. The newest headline leads the group.

const WINDOW_SECONDS = 2 * 86400;
const BILINGUAL_WINDOW_SECONDS = 86400; // the language-free rule below is looser, so it only looks a day back
const MIN_SIMILARITY = 0.72;
const MIN_TOKENS = 4; // shorter headlines are too easily "similar" by accident, so they only group when identical

const tokens = (title) => {
    const words = String(title || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[\p{L}\p{N}]+/gu) || [];
    return new Set(words.filter((w) => w.length > 1));
};

// Names and numbers survive translation: "Anwar", "Petronas", "RM2.5bil", "2026" read the same in Malay and English. Two headlines in
// different languages about one event share several of them. Everyday capitalised words and place names that appear in every story do not count.
const COMMON = new Set(['the', 'this', 'that', 'malaysia', 'malaysian', 'kuala', 'lumpur', 'selangor', 'putrajaya', 'news', 'says', 'said', 'new', 'kata', 'bernama', 'jan', 'feb', 'mac', 'mar', 'apr', 'mei', 'may', 'jun', 'jul', 'ogos', 'aug', 'sep', 'okt', 'oct', 'nov', 'dis', 'dec', 'ahli', 'datuk', 'dato', 'tan', 'sri', 'seri', 'menteri', 'minister']);
const keyTokens = (title) => {
    const out = new Set();
    for (const m of String(title || '').matchAll(/\b(?:RM\s?\d[\d.,]*\w*|[A-Z][a-z]{2,}|[A-Z]{2,}|\d[\d.,]*\s?(?:%|bil\w*|juta|million|billion|ribu|per cent)?)\b/g)) {
        const w = m[0].toLowerCase().replace(/\s+/g, '').replace(/[.,]+$/, '');
        if (!COMMON.has(w) && w.length >= 2) out.add(w);
    }
    return out;
};
const sameEvent = (a, b) => {
    if (a.size < 3 || b.size < 3) return false;
    let inter = 0, numeric = 0;
    for (const w of a) if (b.has(w)) { inter++; if (/\d/.test(w)) numeric++; }
    return inter >= 3 && inter / Math.min(a.size, b.size) >= 0.6 && (numeric >= 1 || inter >= 4);
};

function similarity(a, b) {
    if (!a.size || !b.size) return 0;
    let inter = 0;
    for (const w of a) if (b.has(w)) inter++;
    return inter / (a.size + b.size - inter);
}

/**
 * @param rows  [{ title, source, url, publishedAt, ... }] in any order
 * @returns the lead row of each group, newest first, each with `duplicates` (how many other outlets ran it) and `alsoIn`
 *          ([{ source, url, publishedAt }], one per outlet, newest first). Rows keep all their own fields.
 */
export function clusterHeadlines(rows) {
    const sorted = [...rows].sort((a, b) => b.publishedAt - a.publishedAt);
    const groups = [];
    for (const row of sorted) {
        const t = tokens(row.title), k = keyTokens(row.title);
        let home = null;
        for (const g of groups) {
            if (g.head.publishedAt - row.publishedAt > WINDOW_SECONDS) continue;
            const same = (t.size >= MIN_TOKENS && g.tokens.size >= MIN_TOKENS) ? similarity(t, g.tokens) >= MIN_SIMILARITY : (t.size > 0 && similarity(t, g.tokens) === 1);
            // the same event told in another language or by a wire: shared names and numbers, from a different outlet, within a day
            const mirror = !same && g.head.source !== row.source && g.head.publishedAt - row.publishedAt <= BILINGUAL_WINDOW_SECONDS && sameEvent(k, g.keys);
            if (same || mirror) { home = g; break; }
        }
        if (home) home.others.push(row); else groups.push({ head: row, tokens: t, keys: k, others: [row].slice(1) });
    }
    return groups.map((g) => {
        const seen = new Set([g.head.source]);
        const alsoIn = [];
        for (const o of g.others) { if (!seen.has(o.source)) { seen.add(o.source); alsoIn.push({ source: o.source, url: o.url, publishedAt: o.publishedAt }); } }
        // clusterId, relatedCount and relatedArticles are the same grouping under the names the feed screen uses
        return { ...g.head, duplicates: g.others.length, alsoIn, clusterId: g.others.length ? 'c' + String(g.head.id || g.head.url || g.head.title).slice(0, 24) : null, relatedCount: g.others.length, relatedArticles: g.others.slice(0, 8).map((o) => ({ id: o.id, title: o.title, source: o.source, url: o.url, publishedAt: o.publishedAt })) };
    });
}
