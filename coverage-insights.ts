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
