// Groups near-identical headlines (the same wire story run by several outlets, or one publisher group's sister titles) into one
// entry, so a feed shows the story once with "also in: ..." instead of five times. Pure functions, no database.
//
// Two headlines are the same story when their significant words overlap strongly (Jaccard similarity) and they were published
// within two days of each other. Matching is on words, not on exact text, so punctuation, capitals, accents and a trailing
// outlet name do not matter. The newest headline leads the group.

const WINDOW_SECONDS = 2 * 86400;
const MIN_SIMILARITY = 0.72;
const MIN_TOKENS = 4; // shorter headlines are too easily "similar" by accident, so they only group when identical

const tokens = (title) => {
    const words = String(title || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[\p{L}\p{N}]+/gu) || [];
    return new Set(words.filter((w) => w.length > 1));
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
        const t = tokens(row.title);
        let home = null;
        for (const g of groups) {
            if (g.head.publishedAt - row.publishedAt > WINDOW_SECONDS) continue;
            const same = (t.size >= MIN_TOKENS && g.tokens.size >= MIN_TOKENS) ? similarity(t, g.tokens) >= MIN_SIMILARITY : (t.size > 0 && similarity(t, g.tokens) === 1);
            if (same) { home = g; break; }
        }
        if (home) home.others.push(row); else groups.push({ head: row, tokens: t, others: [row].slice(1) });
    }
    return groups.map((g) => {
        const seen = new Set([g.head.source]);
        const alsoIn = [];
        for (const o of g.others) { if (!seen.has(o.source)) { seen.add(o.source); alsoIn.push({ source: o.source, url: o.url, publishedAt: o.publishedAt }); } }
        return { ...g.head, duplicates: g.others.length, alsoIn };
    });
}
