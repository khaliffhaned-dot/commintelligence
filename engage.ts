// Rules for the Engage pitch board, with no browser or network in them so they can be tested on their own.
// Nothing here calls an AI model: suggestions, attention items and email drafts are fixed rules over the organisation's own data.

export type PitchStatus = 'Drafted' | 'Sent' | 'Replied' | 'Covered' | 'Declined';
export const STATUSES: PitchStatus[] = ['Drafted', 'Sent', 'Replied', 'Covered', 'Declined'];

export interface PitchLike {
    id: string; subject: string; status: PitchStatus | string;
    createdAt?: number | null; sentAt?: number | null; followupAt?: number | null;
    contactName?: string | null; contactOutlet?: string | null; clientName?: string | null; coverageUrl?: string | null;
}
export interface ContactLike { id: string; name: string; outlet?: string | null; beat?: string | null; pitches?: number; covered?: number; lastPitchedAt?: number | null }

const DAY = 86400;
export const daysBetween = (from: number, to: number) => Math.max(0, Math.floor((to - from) / DAY));

/** The day a follow-up falls on when a pitch goes out: `days` from now, as YYYY-MM-DD (the format the API takes). */
export function defaultFollowup(nowSec: number, days = 3): string {
    return new Date((nowSec + days * DAY) * 1000).toISOString().slice(0, 10);
}

// --- Which pitches need a person today ---

export interface AttentionItem { kind: 'followup' | 'awaiting-link' | 'stale-draft'; pitch: PitchLike; days: number; label: string }
export const STALE_DRAFT_DAYS = 3;
export const AWAITING_LINK_DAYS = 7;

/** Follow-ups that are due (most overdue first), then replies still waiting for an article link, then drafts that were never sent. */
export function attentionItems(pitches: PitchLike[], nowSec: number, limit = 8): AttentionItem[] {
    const out: AttentionItem[] = [];
    for (const p of pitches) {
        if (p.status === 'Sent' && p.followupAt && p.followupAt <= nowSec) {
            const d = daysBetween(p.followupAt, nowSec);
            out.push({ kind: 'followup', pitch: p, days: d, label: d === 0 ? 'Follow-up due today' : `Follow-up ${d} day${d === 1 ? '' : 's'} overdue` });
        } else if (p.status === 'Replied' && !p.coverageUrl && p.sentAt && daysBetween(p.sentAt, nowSec) >= AWAITING_LINK_DAYS) {
            const d = daysBetween(p.sentAt, nowSec);
            out.push({ kind: 'awaiting-link', pitch: p, days: d, label: `Replied, no article linked after ${d} days` });
        } else if (p.status === 'Drafted' && p.createdAt && daysBetween(p.createdAt, nowSec) >= STALE_DRAFT_DAYS) {
            const d = daysBetween(p.createdAt, nowSec);
            out.push({ kind: 'stale-draft', pitch: p, days: d, label: `Draft not sent for ${d} days` });
        }
    }
    const rank = { followup: 0, 'awaiting-link': 1, 'stale-draft': 2 } as const;
    out.sort((a, b) => rank[a.kind] - rank[b.kind] || b.days - a.days);
    return out.slice(0, limit);
}

// --- The board ---

export interface BoardCard { pitch: PitchLike; daysIn: number; due: boolean }
/** One list of cards per status, in board order. "Days in stage" counts from when the pitch was sent (or drafted). */
export function boardColumns(pitches: PitchLike[], nowSec: number): Record<PitchStatus, BoardCard[]> {
    const cols = Object.fromEntries(STATUSES.map((s) => [s, [] as BoardCard[]])) as Record<PitchStatus, BoardCard[]>;
    for (const p of pitches) {
        const col = cols[p.status as PitchStatus];
        if (!col) continue;
        const since = (p.status === 'Drafted' ? p.createdAt : p.sentAt || p.createdAt) || nowSec;
        col.push({ pitch: p, daysIn: daysBetween(since, nowSec), due: p.status === 'Sent' && !!p.followupAt && p.followupAt <= nowSec });
    }
    cols.Sent.sort((a, b) => Number(b.due) - Number(a.due) || b.daysIn - a.daysIn);
    return cols;
}

/** The status a card moves to with the "next" button, or null at the end of the road. Covered is only reached by linking an article. */
export function nextStatus(s: string): PitchStatus | null {
    return s === 'Drafted' ? 'Sent' : s === 'Sent' ? 'Replied' : s === 'Replied' ? 'Covered' : null;
}

/** Conversion along the funnel, from the organisation's counts. Rates are of pitches that went out. */
export function funnel(byStatus: Record<string, number>) {
    const sent = (byStatus.Sent || 0) + (byStatus.Replied || 0) + (byStatus.Covered || 0) + (byStatus.Declined || 0);
    const replied = (byStatus.Replied || 0) + (byStatus.Covered || 0);
    const covered = byStatus.Covered || 0;
    const rate = (n: number) => (sent ? Math.round((n / sent) * 1000) / 10 : null);
    return { drafted: byStatus.Drafted || 0, sent, replied, covered, repliedRate: rate(replied), coveredRate: rate(covered) };
}

// --- Who to pitch ---

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'new', 'says', 'will', 'into', 'about', 'after', 'over', 'amid', 'more', 'than', 'its', 'are', 'has', 'have', 'out', 'malaysia', 'malaysian']);
// Words that mean the same beat. A contact's beat and a pitch subject match when they land in the same group.
const BEAT_GROUPS: string[][] = [
    ['finance', 'financial', 'banking', 'bank', 'banks', 'fintech', 'insurance', 'loan', 'loans', 'financing', 'sme', 'smes', 'investment', 'capital', 'economy', 'economic', 'business'],
    ['energy', 'oil', 'gas', 'petroleum', 'solar', 'renewable', 'power', 'electricity', 'utilities'],
    ['property', 'housing', 'real', 'estate', 'construction', 'development', 'developer', 'infrastructure'],
    ['technology', 'tech', 'digital', 'software', 'cyber', 'startup', 'startups', 'data', 'telecom', 'telecommunications', 'internet'],
    ['health', 'healthcare', 'hospital', 'medical', 'medicine', 'vaccine', 'pharma'],
    ['education', 'school', 'schools', 'university', 'students', 'learning', 'graduates'],
    ['plantation', 'palm', 'agriculture', 'farming', 'commodity', 'commodities', 'rubber', 'food'],
    ['transport', 'aviation', 'airline', 'airport', 'logistics', 'shipping', 'rail', 'automotive'],
    ['tourism', 'travel', 'hospitality', 'hotel', 'hotels', 'lifestyle', 'retail', 'consumer'],
    ['politics', 'government', 'policy', 'parliament', 'regulation', 'regulator', 'ministry'],
    ['sustainability', 'esg', 'climate', 'environment', 'carbon', 'green'],
];
const tokens = (s: string) => (String(s || '').toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((w) => !STOP.has(w));
const groupsOf = (words: string[]) => new Set(BEAT_GROUPS.map((g, i) => (words.some((w) => g.includes(w)) ? i : -1)).filter((i) => i >= 0));

export interface Suggestion { contact: ContactLike; score: number; reasons: string[] }
/**
 * Ranks the media list for a pitch subject: same beat first (by meaning, not only by spelling), then a record of getting coverage,
 * then a small penalty for anyone pitched in the last week, so one journalist is not asked twice in a row.
 */
export function suggestContacts(subject: string, contacts: ContactLike[], nowSec: number, limit = 3): Suggestion[] {
    const words = tokens(subject);
    if (!words.length) return [];
    const subjGroups = groupsOf(words);
    const out: Suggestion[] = [];
    for (const c of contacts) {
        const beatWords = tokens(c.beat || '');
        let score = 0;
        const reasons: string[] = [];
        const shared = beatWords.filter((w) => words.includes(w));
        if (shared.length) { score += 4 * shared.length; reasons.push(`covers ${c.beat}`); }
        else {
            const cg = groupsOf(beatWords);
            if ([...cg].some((g) => subjGroups.has(g))) { score += 4; reasons.push(`covers ${c.beat}`); }
        }
        if (score === 0) continue; // never suggest someone whose beat does not fit
        if ((c.pitches || 0) > 0 && (c.covered || 0) > 0) { score += 2 * Math.min(1, (c.covered || 0) / (c.pitches || 1)) + 1; reasons.push(`${c.covered} of ${c.pitches} pitched got coverage`); }
        if (c.lastPitchedAt && nowSec - c.lastPitchedAt < 7 * DAY) { score -= 3; reasons.push('pitched in the last week'); }
        out.push({ contact: c, score, reasons });
    }
    return out.sort((a, b) => b.score - a.score || a.contact.name.localeCompare(b.contact.name)).slice(0, limit);
}

// --- Email drafts: fixed templates the person edits, not generated text ---

const firstName = (n?: string | null) => (String(n || '').trim().split(/\s+/)[0]) || 'there';
const fmtDate = (sec: number) => new Date(sec * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Asia/Kuala_Lumpur' });

export function pitchEmail(p: { subject: string; contactName?: string | null; clientName?: string | null }): string {
    const who = p.clientName ? ` on behalf of ${p.clientName}` : '';
    return [
        `Subject: ${p.subject}`,
        '',
        `Hi ${firstName(p.contactName)},`,
        '',
        `I'm writing${who} with a story that may suit your coverage: ${p.subject}.`,
        '',
        '- Why now: [the news hook]',
        '- Who can speak: [spokesperson and role]',
        '- What we can share: [data, images, an interview slot]',
        '',
        'Would this be useful for you? I can send more details or set up a call at a time that suits you.',
        '',
        'Best regards,',
        '[Your name]',
    ].join('\n');
}

export function followUpEmail(p: { subject: string; contactName?: string | null; sentAt?: number | null }): string {
    const when = p.sentAt ? ` on ${fmtDate(p.sentAt)}` : '';
    return [
        `Subject: Following up: ${p.subject}`,
        '',
        `Hi ${firstName(p.contactName)},`,
        '',
        `I'm following up on my note${when} about "${p.subject}". I know your inbox is full, so I'll keep this short.`,
        '',
        'If it is not a fit, a quick line is all I need. If it is, I can send the details or arrange a call today.',
        '',
        'Thank you for your time.',
        '',
        'Best regards,',
        '[Your name]',
    ].join('\n');
}

// --- Campaigns: a plan becomes draft pitches, and the board rolls pitches back up by campaign ---

export interface CampaignPlan { campaignName: string; keyMessage: string; timeline: { phase: string; duration: string; description: string }[]; angles: string[] }
const clipText = (v: unknown, n: number) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '').replace(/\s+/g, ' ').trim().slice(0, n);
export const MAX_ANGLES = 5;

/**
 * Turns whatever the model returned into a plan the page can show safely: text only, trimmed, capped, and never a crash on a missing or
 * oddly shaped field. Returns null when there is no usable name or key message. If the model gave no pitch angles, the key message is the one angle.
 */
export function cleanPlan(raw: any): CampaignPlan | null {
    if (!raw || typeof raw !== 'object') return null;
    const campaignName = clipText(raw.campaignName, 120), keyMessage = clipText(raw.keyMessage, 300);
    if (!campaignName || !keyMessage) return null;
    const timeline = (Array.isArray(raw.timeline) ? raw.timeline : []).filter((t: any) => t && typeof t === 'object').slice(0, 6)
        .map((t: any) => ({ phase: clipText(t.phase, 60), duration: clipText(t.duration, 40), description: clipText(t.description, 400) })).filter((t: any) => t.phase || t.description);
    const seen = new Set<string>();
    const angles = (Array.isArray(raw.pitchAngles) ? raw.pitchAngles : []).map((a: unknown) => clipText(a, 200)).filter((a: string) => {
        const k = a.toLowerCase();
        if (!a || seen.has(k)) return false;
        seen.add(k); return true;
    }).slice(0, MAX_ANGLES);
    return { campaignName, keyMessage, timeline, angles: angles.length ? angles : [clipText(keyMessage, 200)] };
}

export interface CampaignRollup { name: string; total: number; byStatus: Record<PitchStatus, number>; sent: number; covered: number; coveredRate: number | null; due: number }
export const campaignKey = (s: string | null | undefined) => String(s || '').trim().toLowerCase();

/** One line per campaign (pitches with no campaign are left out): counts per stage, how many went out, how many got coverage, how many follow-ups are due. */
export function campaignRollup(pitches: (PitchLike & { campaign?: string | null })[], nowSec: number): CampaignRollup[] {
    const map = new Map<string, CampaignRollup>();
    for (const p of pitches) {
        const k = campaignKey(p.campaign);
        if (!k) continue;
        let r = map.get(k);
        if (!r) { r = { name: String(p.campaign).trim(), total: 0, byStatus: Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<PitchStatus, number>, sent: 0, covered: 0, coveredRate: null, due: 0 }; map.set(k, r); }
        r.total++;
        if (r.byStatus[p.status as PitchStatus] !== undefined) r.byStatus[p.status as PitchStatus]++;
        if (p.status === 'Sent' && p.followupAt && p.followupAt <= nowSec) r.due++;
    }
    for (const r of map.values()) {
        r.sent = r.byStatus.Sent + r.byStatus.Replied + r.byStatus.Covered + r.byStatus.Declined;
        r.covered = r.byStatus.Covered;
        r.coveredRate = r.sent ? Math.round((r.covered / r.sent) * 1000) / 10 : null;
    }
    return [...map.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
}
