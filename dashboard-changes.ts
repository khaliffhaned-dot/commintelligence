// "What changed": the few things that are different about this week, worked out by fixed rules from the stored coverage.
//
// NOT ON THE PAGE at the moment: the briefing shows Social buzz in this place instead. The rules and their tests are kept because
// docs/DASHBOARD-INTELLIGENCE-UPGRADE.md still asks for a "What changed" panel, and they are what it would be built from.
//
// Three rules, in the order a comms team reads them: how much was written, how it leaned, and which topics are rising. Each line carries
// its own denominator, because a change out of five articles is not the same as a change out of five hundred, and each one says which
// coverage to open to check it. Nothing here is written or rated by a model: the sentiment tags behind the second rule are AI estimates,
// which is why that line says so.
//
// Two rules the plan asks for are deliberately missing. Sector and outlet movement need the previous period's sectors and outlets, which
// /api/overview does not return, and inventing a baseline from the current window would be a made-up comparison.

export interface TrendDay { day: string; n: number; pos: number; neg: number }
export interface TopicCount { term: string; n: number }
/** `evidence` says what to open to check the line: the stored coverage, or the coverage for one term. */
export type Evidence = { kind: 'coverage' } | { kind: 'term'; term: string };
export interface Change { tone: 'up' | 'down' | 'flat'; text: string; detail: string; evidence: Evidence }

/** Whole days only, newest last. Today is left out: it is still being collected, so comparing it with a whole day would overstate a fall. */
export function completeDays(trend: TrendDay[], todayYmd: string): TrendDay[] {
    return [...trend].filter((r) => r && r.day && r.day < todayYmd).sort((a, b) => (a.day < b.day ? -1 : 1));
}

const pct = (now: number, before: number) => Math.round(((now - before) / before) * 100);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/**
 * Volume and tone over the last `window` whole days against the `window` before them. Returns nothing rather than a weak claim when
 * there are not two full windows, or when the numbers are too small for a percentage to mean anything.
 */
export function volumeAndTone(trend: TrendDay[], todayYmd: string, window = 3): Change[] {
    const days = completeDays(trend, todayYmd);
    if (days.length < window * 2) return [];
    const now = days.slice(-window), before = days.slice(-window * 2, -window);
    const sum = (rows: TrendDay[], k: 'n' | 'pos' | 'neg') => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
    const out: Change[] = [];
    const span = `the last ${window} days against the ${window} before`;

    const nowN = sum(now, 'n'), beforeN = sum(before, 'n');
    if (beforeN >= 20 && nowN >= 20) {
        const change = pct(nowN, beforeN);
        if (Math.abs(change) >= 15) {
            out.push({
                tone: change > 0 ? 'up' : 'down',
                text: `Coverage is ${change > 0 ? 'up' : 'down'} ${Math.abs(change)}%: ${plural(nowN, 'article')}, against ${beforeN}.`,
                detail: `Counted over ${span}. Today is left out because it is still being collected.`,
                evidence: { kind: 'coverage' },
            });
        }
    }

    // Net sentiment is positive minus negative as a share of the articles in the window, the same measure the figures above use.
    const net = (rows: TrendDay[]) => { const n = sum(rows, 'n'); return n ? Math.round(((sum(rows, 'pos') - sum(rows, 'neg')) / n) * 100) : null; };
    const nowNet = net(now), beforeNet = net(before);
    if (nowNet !== null && beforeNet !== null && nowN >= 20 && beforeN >= 20) {
        const move = nowNet - beforeNet;
        if (Math.abs(move) >= 5) {
            const sign = (v: number) => (v > 0 ? '+' : '') + v;
            out.push({
                tone: move > 0 ? 'up' : 'down',
                text: `Net sentiment moved ${move > 0 ? 'up' : 'down'} ${Math.abs(move)} points, from ${sign(beforeNet)} to ${sign(nowNet)}.`,
                detail: `Across ${plural(nowN, 'article')} over ${span}. Sentiment tags are AI estimates from headlines and can be wrong.`,
                evidence: { kind: 'coverage' },
            });
        }
    }
    return out;
}

/**
 * Topics rising in the last 24 hours against the 24 before them. `now` counts the last 24 hours; `two` counts the last 48, so the
 * earlier day is what is left when the first is taken away.
 *
 * `capped` says the counting hit its article limit, which makes the earlier day look smaller than it was. Nothing is claimed then.
 */
export function risingTopics(now: TopicCount[], two: TopicCount[], capped: boolean, limit = 2): Change[] {
    if (capped) return [];
    const earlier = new Map(two.map((t) => [t.term.toLowerCase(), t.n]));
    return now
        .map((t) => ({ term: t.term, n: t.n, before: Math.max(0, (earlier.get(t.term.toLowerCase()) ?? t.n) - t.n) }))
        .filter((t) => t.n >= 4 && (t.before === 0 || t.n >= t.before * 2))
        .sort((a, b) => b.n - a.n)
        .slice(0, limit)
        .map((t) => ({
            tone: 'up' as const,
            text: t.before === 0
                ? `“${t.term}” is new today: ${plural(t.n, 'headline')}, none the day before.`
                : `“${t.term}” is rising: ${plural(t.n, 'headline')} today, against ${t.before} the day before.`,
            detail: 'Counted from the words in stored headlines over the last 24 hours, not written by a model.',
            evidence: { kind: 'term', term: t.term },
        }));
}
