// Clippings library: the rules for a clipping record and its CSV. Pure, so they can be tested.
export const KINDS = ['print', 'tv', 'radio', 'video', 'audio', 'social', 'web', 'other'];
export const KIND_LABELS = { print: 'Print', tv: 'TV', radio: 'Radio', video: 'Video', audio: 'Audio', social: 'Social', web: 'Web', other: 'Other' };
export const LANGUAGES = ['ms', 'en', 'zh', 'ta', 'mixed', 'unknown'];
export const SENTIMENTS = ['Positive', 'Neutral', 'Negative'];

const clip = (v, n) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, n);
const dateOk = (s) => !s || (/^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(Date.parse(s)));

/**
 * A clipping from user input, merged over an existing row when editing. Returns { v } or { error }.
 * A figure that was entered must say where it came from: an audience number with no source is not recorded.
 */
export function cleanClipping(b, cur = null) {
    const base = cur || { kind: null, title: '', outlet: null, programme: null, section: null, aired_at: null, duration_sec: null, language: 'unknown', url: null, audience_figure: null, audience_source: null, sentiment: null, notes: null, file_name: null, file_sha256: null };
    const pick = (k, col, n) => (b[k] !== undefined ? clip(b[k], n) || null : base[col] ?? null);
    const kind = b.kind !== undefined ? b.kind : base.kind;
    if (!KINDS.includes(kind)) return { error: 'Choose what kind of clipping this is.' };
    const title = b.title !== undefined ? clip(b.title, 200) : base.title;
    if (!title || title.length < 2) return { error: 'Give the clipping a title.' };
    const language = b.language !== undefined ? b.language : base.language;
    if (!LANGUAGES.includes(language)) return { error: 'Unknown language.' };
    const airedAt = b.airedAt !== undefined ? clip(b.airedAt, 25) || null : base.aired_at;
    if (!dateOk(airedAt)) return { error: 'That date is not valid. Use a date like 2026-12-02, with a time if you have one.' };
    let duration = base.duration_sec;
    if (b.durationSec !== undefined) { duration = b.durationSec === '' || b.durationSec === null ? null : Number(b.durationSec); if (duration !== null && (!Number.isFinite(duration) || duration < 0 || duration > 86400)) return { error: 'Duration is in seconds, up to 24 hours.' }; if (duration !== null) duration = Math.round(duration); }
    let url = base.url;
    if (b.url !== undefined) { const s = clip(b.url, 1000); url = null; if (s) { try { const u = new URL(s); if (!/^https?:$/.test(u.protocol)) throw new Error('x'); url = u.href; } catch { return { error: 'Use an http or https link.' }; } } }
    let figure = base.audience_figure, source = base.audience_source;
    if (b.audienceFigure !== undefined) { figure = b.audienceFigure === '' || b.audienceFigure === null ? null : Number(b.audienceFigure); if (figure !== null && (!Number.isFinite(figure) || figure < 0 || figure > 5e9)) return { error: 'The audience figure must be a number of people.' }; if (figure !== null) figure = Math.round(figure); }
    if (b.audienceSource !== undefined) source = clip(b.audienceSource, 200) || null;
    if (figure !== null && !source) return { error: 'Say where the audience figure came from, such as an audit bureau, a rate card or the outlet. A number with no source is not recorded.' };
    if (figure === null) source = null;
    let sentiment = base.sentiment;
    if (b.sentiment !== undefined) { sentiment = b.sentiment || null; if (sentiment !== null && !SENTIMENTS.includes(sentiment)) return { error: 'Sentiment is Positive, Neutral or Negative.' }; }
    const sha = b.fileSha256 !== undefined ? (/^[0-9a-f]{64}$/i.test(String(b.fileSha256 || '')) ? String(b.fileSha256).toLowerCase() : null) : base.file_sha256;
    return { v: { kind, title, outlet: pick('outlet', 'outlet', 150), programme: pick('programme', 'programme', 150), section: pick('section', 'section', 100), airedAt, durationSec: duration, language, url, audienceFigure: figure, audienceSource: source, sentiment, fileName: pick('fileName', 'file_name', 200), fileSha256: sha, notes: pick('notes', 'notes', 2000) } };
}

/** A spreadsheet cell that cannot run as a formula, quoted for CSV. */
export const csvCell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };

export const CSV_HEAD = ['Kind', 'Title', 'Outlet', 'Programme', 'Page or section', 'Aired or published', 'Duration (s)', 'Language', 'Link', 'Audience figure (entered)', 'Audience source', 'Sentiment (set by a person)', 'Case status', 'File SHA-256', 'Notes'];
export const csvRow = (r) => [KIND_LABELS[r.kind] || r.kind, r.title, r.outlet, r.programme, r.section, r.aired_at, r.duration_sec, r.language, r.url, r.audience_figure, r.audience_source, r.sentiment, r.case_status, r.file_sha256, r.notes].map(csvCell).join(',');
