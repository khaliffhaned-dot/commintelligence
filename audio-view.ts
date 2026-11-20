// Rules for the Audio Coverage screen, with no browser in them so they can be tested on their own.
export type Sentiment = 'Positive' | 'Neutral' | 'Negative';
export interface Mention { id: string; entity: string; context?: string | null; startSec: number; sentiment: Sentiment; confidence?: number | null; via?: 'speech' | 'screen' }
export interface Segment { start: number; end?: number; text: string }

/** Colour is never the only signal: every sentiment also has a symbol and a word. */
export const SENTIMENT_MARK: Record<Sentiment, { symbol: string; label: string; cls: string }> = {
    Positive: { symbol: '▲', label: 'Positive', cls: 'pos' },
    Neutral: { symbol: '●', label: 'Neutral', cls: 'neu' },
    Negative: { symbol: '▼', label: 'Negative', cls: 'neg' },
};

export function fmtTime(sec: number): string {
    const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}

export const clampTime = (t: number, duration: number) => Math.min(Math.max(0, t), duration > 0 ? duration : Math.max(0, t));
/** Where a keyboard seek lands: `delta` seconds from `t`, kept inside the clip. */
export const seekBy = (t: number, delta: number, duration: number) => clampTime(t + delta, duration);

export const filterMentions = (list: Mention[], by: 'all' | Sentiment) => (by === 'all' ? list : list.filter((m) => m.sentiment === by));

/** Tick marks for the scrubber: where each mention sits, as a percentage of the clip. */
export function ticks(duration: number, mentions: Mention[]) {
    if (!(duration > 0)) return [];
    return mentions.map((m) => ({ id: m.id, pct: Math.round(Math.min(100, Math.max(0, (m.startSec / duration) * 100)) * 10) / 10, sentiment: m.sentiment }));
}

/**
 * A thin ribbon over time: each slice takes the sentiment of the most recent mention within `hold` seconds, and is empty (null) where nothing
 * was said about the brand. It is a picture of where the mentions are, not a measurement.
 */
export function ribbon(duration: number, mentions: Mention[], buckets = 60, hold = 30): { sentiment: Sentiment | null }[] {
    if (!(duration > 0)) return [];
    const sorted = [...mentions].sort((a, b) => a.startSec - b.startSec);
    return Array.from({ length: buckets }, (_, i) => {
        const t = ((i + 0.5) / buckets) * duration;
        let hit: Mention | null = null;
        for (const m of sorted) { if (m.startSec <= t && t - m.startSec <= hold) hit = m; if (m.startSec > t) break; }
        return { sentiment: hit ? hit.sentiment : null };
    });
}

/** The segment being spoken at time t: the last one that has started. -1 before the first. */
export function activeSegment(segments: Segment[], t: number): number {
    let idx = -1;
    for (let i = 0; i < segments.length; i++) { if (segments[i].start <= t) idx = i; else break; }
    return idx;
}

export interface Part { text: string; mention?: Mention }
/** A segment's text cut into plain pieces and highlighted mentions. A mention is highlighted where its name appears in the text of the segment it falls in. */
export function splitSegment(seg: Segment, index: number, segments: Segment[], mentions: Mention[]): Part[] {
    const end = seg.end ?? (segments[index + 1] ? segments[index + 1].start : Infinity);
    const here = mentions.filter((m) => m.via !== 'screen' && m.startSec >= seg.start && m.startSec < end); // what was seen on screen is not in the words
    const found: { from: number; to: number; m: Mention }[] = [];
    const lower = seg.text.toLowerCase();
    for (const m of here) {
        const at = lower.indexOf(String(m.entity).toLowerCase());
        if (at >= 0 && !found.some((f) => at < f.to && at + m.entity.length > f.from)) found.push({ from: at, to: at + m.entity.length, m });
    }
    found.sort((a, b) => a.from - b.from);
    const parts: Part[] = [];
    let pos = 0;
    for (const f of found) { if (f.from > pos) parts.push({ text: seg.text.slice(pos, f.from) }); parts.push({ text: seg.text.slice(f.from, f.to), mention: f.m }); pos = f.to; }
    if (pos < seg.text.length) parts.push({ text: seg.text.slice(pos) });
    return parts.length ? parts : [{ text: seg.text }];
}

export const mentionLabel = (m: Mention) => `${m.entity}, ${SENTIMENT_MARK[m.sentiment].label.toLowerCase()}, at ${fmtTime(m.startSec)}`;
