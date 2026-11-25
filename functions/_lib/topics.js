// Topics of the day: the words and short phrases that recur across recent headlines. Plain counting, no AI: a term is counted once per headline,
// common words (English and Malay) and the word "Malaysia" itself are skipped, and a two-word phrase replaces its single words when it carries
// most of their count. Each term also gets the average tone of the headlines it appears in, from the sentiment tags those headlines already have.

const STOP = new Set(`a an the and or but of to in on at by for with from as is are was were be been being it its this that these those he she they we you i his her their our your my
will would can could may might must shall should has have had do does did not no yes than then so if about after before over under into out up down off more most less new news says said say
amid vs via also just now today yesterday tomorrow year years one two three first last next how what when where who why which all any some other report reports reported get gets got
malaysia malaysian malaysians kuala lumpur berita
yang dan di ke dari untuk dengan pada ini itu akan telah sudah ada tidak bukan juga atau kata oleh kepada dalam sebagai lebih antara mereka kami kita saya beliau tahun baharu baru selepas
sebelum hari bagi serta kerana lagi masih boleh perlu mahu apabila seorang para`.split(/\s+/));

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
const MIN_DOCS = 2, MAX_TERMS = 24, BIGRAM_SHARE = 0.7;

const tokensOf = (title) => (String(title || '').replace(/['’]s\b/gi, '').match(WORD) || [])
    .map((w) => w.replace(/^[-'’]+|[-'’]+$/g, ''))
    .filter((w) => w.length >= 3 && w.length <= 24 && /\p{L}/u.test(w));

const nice = (w) => (w === w.toUpperCase() && w.length <= 6 ? w : w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w);

/**
 * rows: [{ title, sentiment, classified }]. Returns [{ term, n, net }] most frequent first.
 * n is the number of headlines containing the term. net is the share of positive minus negative among its tagged headlines (-1 to 1), or null when fewer than 3 are tagged.
 */
export function extractTopics(rows, { max = MAX_TERMS } = {}) {
    const stats = new Map(); // key -> { shown, n, pos, neg, tagged, words }
    const bump = (key, shown, words, row) => {
        let s = stats.get(key);
        if (!s) { s = { shown, n: 0, pos: 0, neg: 0, tagged: 0, words }; stats.set(key, s); }
        s.n++;
        if (row.classified && (row.sentiment === 'Positive' || row.sentiment === 'Negative' || row.sentiment === 'Neutral')) {
            s.tagged++;
            if (row.sentiment === 'Positive') s.pos++; else if (row.sentiment === 'Negative') s.neg++;
        }
    };
    for (const row of rows) {
        const toks = tokensOf(row.title);
        const seen = new Set();
        for (let i = 0; i < toks.length; i++) {
            const a = toks[i].toLowerCase();
            if (STOP.has(a)) continue;
            if (!seen.has(a)) { seen.add(a); bump(a, nice(toks[i]), [a], row); }
            const b = toks[i + 1] && toks[i + 1].toLowerCase();
            if (b && !STOP.has(b) && b !== a) {
                const key = a + ' ' + b;
                if (!seen.has(key)) { seen.add(key); bump(key, nice(toks[i]) + ' ' + nice(toks[i + 1]), [a, b], row); }
            }
        }
    }
    const all = [...stats.entries()].filter(([, s]) => s.n >= MIN_DOCS);
    const bigrams = all.filter(([, s]) => s.words.length === 2);
    const kept = all.filter(([, s]) => s.words.length === 2 || !bigrams.some(([, g]) => g.words.includes(s.words[0]) && g.n >= BIGRAM_SHARE * s.n));
    return kept
        .sort((x, y) => y[1].n - x[1].n || y[1].words.length - x[1].words.length || x[0].localeCompare(y[0]))
        .slice(0, max)
        .map(([, s]) => ({ term: s.shown, n: s.n, net: s.tagged >= 3 ? Math.round(((s.pos - s.neg) / s.tagged) * 100) / 100 : null }));
}
