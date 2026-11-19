// What changed in a client's coverage, in plain sentences, worked out by fixed rules from the numbers on the screen.
// No AI is involved and nothing here is estimated: every sentence comes from a count the page also shows.

export interface PeriodSummary { mentions: number; negative: number; tagged: number; netSentiment: number | null }
export interface CoverageLike {
    mentions: number; netSentiment: number | null; tagged: number; reviewed?: number; truncated?: boolean;
    sentiment: { Negative: number };
    previous?: PeriodSummary | null;
    shareOfVoice?: { name: string; mentions: number; isClient: boolean }[];
    topSources?: { source: string; n: number }[];
}
export type Tone = 'good' | 'bad' | 'info';
export interface Insight { tone: Tone; text: string }

const signed = (n: number) => (n > 0 ? '+' : '') + n;
export const pctChange = (now: number, before: number): number | null => (before > 0 ? Math.round(((now - before) / before) * 100) : null);

/** "up 12% on the period before", "new: none in the period before", or '' when there is nothing to compare with. */
export function deltaText(now: number, before: number | null | undefined): string {
    if (before === null || before === undefined) return '';
    if (before === 0) return now > 0 ? 'none in the period before' : 'no change';
    const p = pctChange(now, before)!;
    return p === 0 ? 'no change on the period before' : `${p > 0 ? '▲' : '▼'} ${Math.abs(p)}% on the period before`;
}

/** Net sentiment moved by this many points, as text; '' when either period has too few tagged mentions to say. */
export function pointsText(now: number | null, before: number | null | undefined, taggedNow: number, taggedBefore: number | null | undefined): string {
    if (now === null || before === null || before === undefined || taggedNow < 5 || (taggedBefore ?? 0) < 5) return '';
    const d = now - before;
    return d === 0 ? 'no change on the period before' : `${d > 0 ? '▲' : '▼'} ${Math.abs(d)} points on the period before`;
}

const ORDER: Record<Tone, number> = { bad: 0, good: 1, info: 2 };

/** Up to five things worth a look, worst news first. */
export function coverageInsights(cov: CoverageLike, clientName: string, limit = 5): Insight[] {
    const out: Insight[] = [];
    const p = cov.previous || null;
    if (p) {
        const dm = cov.mentions - p.mentions;
        if (p.mentions === 0 && cov.mentions >= 3) out.push({ tone: 'info', text: `${cov.mentions} mentions in this period, and none in the one before.` });
        else if (p.mentions > 0 && Math.abs(dm) >= 3) {
            const pc = pctChange(cov.mentions, p.mentions)!;
            if (Math.abs(pc) >= 25) out.push({ tone: 'info', text: `Coverage is ${dm > 0 ? 'up' : 'down'} ${Math.abs(pc)}% on the period before (${cov.mentions} mentions, from ${p.mentions}).` });
        }
        const neg = cov.sentiment.Negative, pn = p.negative;
        if (neg - pn >= 3 && (pn === 0 || neg / pn >= 1.5)) out.push({ tone: 'bad', text: `Negative mentions rose from ${pn} to ${neg}.` });
        else if (pn - neg >= 3 && neg / pn <= 0.67) out.push({ tone: 'good', text: `Negative mentions fell from ${pn} to ${neg}.` });
        if (cov.netSentiment !== null && p.netSentiment !== null && cov.tagged >= 5 && p.tagged >= 5) {
            const d = cov.netSentiment - p.netSentiment;
            if (Math.abs(d) >= 10) out.push({ tone: d > 0 ? 'good' : 'bad', text: `Net sentiment ${d > 0 ? 'improved' : 'fell'} by ${Math.abs(d)} points (${signed(p.netSentiment)} to ${signed(cov.netSentiment)}).` });
        }
    } else if (cov.truncated) {
        out.push({ tone: 'info', text: 'Only the newest stories could be read for this period, so it is not compared with the one before.' });
    }
    const rivals = (cov.shareOfVoice || []).filter((v) => !v.isClient);
    if (rivals.length) {
        const top = rivals.reduce((a, b) => (b.mentions > a.mentions ? b : a));
        if (top.mentions > cov.mentions) out.push({ tone: 'info', text: `${top.name} was named ${top.mentions} times, more than ${clientName} (${cov.mentions}).` });
        else if (cov.mentions > top.mentions) out.push({ tone: 'good', text: `${clientName} has more mentions than any competitor you named.` });
    }
    const ts = cov.topSources && cov.topSources[0];
    if (ts && cov.mentions >= 10 && ts.n / cov.mentions >= 0.4) out.push({ tone: 'info', text: `${Math.round((ts.n / cov.mentions) * 100)}% of mentions come from one source, ${ts.source}.` });
    if (cov.tagged >= 10 && (cov.reviewed || 0) / cov.tagged < 0.1) out.push({ tone: 'info', text: `Only ${cov.reviewed || 0} of ${cov.tagged} sentiment tags have been checked by your team. The rest are AI-made.` });
    return out.sort((a, b) => ORDER[a.tone] - ORDER[b.tone]).slice(0, limit);
}

// --- All clients side by side ---

export interface PortfolioRow {
    id: string; name: string; industry?: string; hasWatchlist?: boolean;
    mentions: number; positive: number; neutral: number; negative: number; tagged: number; netSentiment: number | null;
    previous: PeriodSummary | null; series: number[]; partial?: boolean;
}
export interface Flag { tone: Tone; text: string }

/** Short reasons a client needs a look, worst first. Nothing is said about a client that is simply quiet and steady. */
export function portfolioFlags(r: PortfolioRow): Flag[] {
    const out: Flag[] = [];
    const p = r.previous;
    if (p) {
        if (r.negative - p.negative >= 3 && (p.negative === 0 || r.negative / p.negative >= 1.5)) out.push({ tone: 'bad', text: `Negative up from ${p.negative} to ${r.negative}` });
        if (r.netSentiment !== null && p.netSentiment !== null && r.tagged >= 5 && p.tagged >= 5) {
            const d = r.netSentiment - p.netSentiment;
            if (d <= -10) out.push({ tone: 'bad', text: `Sentiment down ${Math.abs(d)} points` });
            else if (d >= 10) out.push({ tone: 'good', text: `Sentiment up ${d} points` });
        }
        const dm = r.mentions - p.mentions;
        if (r.mentions === 0 && p.mentions >= 3) out.push({ tone: 'info', text: `No coverage, after ${p.mentions} before` });
        else if (p.mentions > 0 && Math.abs(dm) >= 5 && Math.abs(dm) / p.mentions >= 0.5) out.push({ tone: 'info', text: `Coverage ${dm > 0 ? 'up' : 'down'} ${Math.round((Math.abs(dm) / p.mentions) * 100)}%` });
    } else if (r.negative >= 3 && r.tagged > 0 && r.negative / r.tagged >= 0.4) out.push({ tone: 'bad', text: `${r.negative} negative of ${r.tagged} tagged` });
    if (r.partial) out.push({ tone: 'info', text: 'Only the newest stories were read' });
    return out.sort((a, b) => ORDER[a.tone] - ORDER[b.tone]);
}

/** How urgently a client needs a look: bad news counts most, then how many negative stories there are, then big swings in volume. */
export function attentionScore(r: PortfolioRow): number {
    const f = portfolioFlags(r);
    return f.filter((x) => x.tone === 'bad').length * 100 + Math.min(r.negative, 20) + f.filter((x) => x.tone === 'info').length;
}

export type PortfolioSort = 'attention' | 'mentions' | 'name';
export function sortPortfolio<T extends PortfolioRow>(rows: T[], by: PortfolioSort = 'attention'): T[] {
    const byName = (a: T, b: T) => a.name.localeCompare(b.name);
    const copy = [...rows];
    if (by === 'name') return copy.sort(byName);
    if (by === 'mentions') return copy.sort((a, b) => b.mentions - a.mentions || byName(a, b));
    return copy.sort((a, b) => attentionScore(b) - attentionScore(a) || b.mentions - a.mentions || byName(a, b));
}

export function portfolioSummary(rows: PortfolioRow[]) {
    const withPrev = rows.filter((r) => r.previous);
    return {
        clients: rows.length,
        withCoverage: rows.filter((r) => r.mentions > 0).length,
        mentions: rows.reduce((n, r) => n + r.mentions, 0),
        previousMentions: withPrev.length ? withPrev.reduce((n, r) => n + (r.previous as PeriodSummary).mentions, 0) : null,
        comparedClients: withPrev.length,
        negative: rows.reduce((n, r) => n + r.negative, 0),
        needAttention: rows.filter((r) => portfolioFlags(r).some((f) => f.tone === 'bad')).length,
    };
}

/** A small line for a client's mentions per day: the path to draw, and the last point. Flat at the bottom when there is nothing. */
export function sparkPath(values: number[], w = 84, h = 28, pad = 3): { d: string; last: { x: number; y: number } | null } {
    if (!values.length) return { d: '', last: null };
    const max = Math.max(...values, 1);
    const step = values.length > 1 ? (w - 2 * pad) / (values.length - 1) : 0;
    const pts = values.map((v, i) => ({ x: Math.round((pad + i * step) * 10) / 10, y: Math.round((h - pad - (v / max) * (h - 2 * pad)) * 10) / 10 }));
    return { d: pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(''), last: pts[pts.length - 1] };
}
