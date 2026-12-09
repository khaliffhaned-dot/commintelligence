// Which language a headline is written in: a script and word guess, so an estimate. Shown as a small pill on each story.
export type Lang = 'en' | 'ms' | 'zh' | 'ta';
export const LANG_LABEL: Record<Lang, string> = { en: 'EN', ms: 'BM', zh: '中文', ta: 'தமிழ்' };

const MS_WORDS = /\b(yang|dan|untuk|dengan|akan|pada|ini|itu|dalam|daripada|kepada|kerajaan|tidak|bagi|oleh|kata|menteri|mahu|telah|sedang|lebih|semua|baharu|negeri|polis|projek|harga|rakyat)\b/gi;

export function langOf(text: string): Lang {
    const t = String(text || '');
    if (/[一-鿿]/.test(t)) return 'zh';
    if (/[஀-௿]/.test(t)) return 'ta';
    return (t.match(MS_WORDS) || []).length >= 2 ? 'ms' : 'en';
}
