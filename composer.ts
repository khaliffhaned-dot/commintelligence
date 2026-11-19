// Rules for the campaign Composer screen, with no browser or network in them so they can be tested on their own.
// What people see here names no AI model: quality choices are described by what they are for, not by who runs them.

export const COMPOSER_LANGUAGES = [
    { value: 'en', label: 'English', lang: 'en' },
    { value: 'ms', label: 'Bahasa Malaysia', lang: 'ms' },
    { value: 'zh', label: '中文', lang: 'zh-Hans' },
    { value: 'ta', label: 'தமிழ்', lang: 'ta' },
];
export const COMPOSER_FORMATS = [
    { value: 'general', label: 'Campaign copy' },
    { value: 'social', label: 'Social post' },
    { value: 'press', label: 'Press release lead' },
    { value: 'email', label: 'Email' },
    { value: 'ad', label: 'Short ad' },
];
export const COMPOSER_QUALITIES = [
    { value: 'standard', label: 'Standard', hint: 'A good balance of speed and quality' },
    { value: 'fast', label: 'Quick', hint: 'Fastest, for a lot of options' },
    { value: 'polish', label: 'Polished', hint: 'Slower, for copy you will publish' },
];
export const MAX_BRIEF = 2000;
export const MAX_BANNED = 30;
export const MAX_EXAMPLES = 3;

export const langAttr = (value: string) => (COMPOSER_LANGUAGES.find((l) => l.value === value) || COMPOSER_LANGUAGES[0]).lang;

export interface DraftText { headline?: string; body?: string; cta?: string; hashtags?: string[] }

/** One draft as plain text, ready to paste into an email or a post: headline, body, call to action and hashtags, with empty parts left out. */
export function variantText(v: DraftText): string {
    const tags = (v.hashtags || []).filter(Boolean).join(' ');
    return [v.headline, v.body, v.cta, tags].map((s) => String(s || '').trim()).filter(Boolean).join('\n\n');
}

/** Hashtags typed into one box: split on spaces and commas, each given a #, no duplicates. */
export function tagsFromText(s: string): string[] {
    const seen = new Set<string>();
    return String(s || '').split(/[\s,]+/).map((t) => t.replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, '')).filter(Boolean).map((t) => '#' + t)
        .filter((t) => !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, 8);
}

/** The subject line for a pitch made from a draft: the headline, or the start of the body when there is none. */
export function pitchSubject(v: DraftText): string {
    const h = String(v.headline || '').trim();
    if (h) return h.slice(0, 200);
    const b = String(v.body || '').replace(/\s+/g, ' ').trim();
    return b.length > 120 ? b.slice(0, 117).trimEnd() + '…' : b;
}

/** Banned words typed one per line or separated by commas: trimmed, lower-cased, no duplicates, capped. */
export function bannedFromText(s: string): string[] {
    return [...new Set(String(s || '').split(/[\n,]/).map((w) => w.trim().toLowerCase()).filter(Boolean))].slice(0, MAX_BANNED);
}

/** Example texts typed into one box, separated by a line holding only ---. Empty ones are dropped. */
export function examplesFromText(s: string): string[] {
    return String(s || '').split(/^\s*---+\s*$/m).map((e) => e.trim()).filter(Boolean).slice(0, MAX_EXAMPLES);
}
export const examplesToText = (examples: string[]) => (examples || []).join('\n---\n');
