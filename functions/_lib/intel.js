// Shared helpers for the Malaysia communications intelligence pipeline
// (direct outlet RSS -> Workers AI tagging -> D1 + client WhatsApp dark social).

export const SECTORS = [
    'Banking & Finance', 'Energy & Utilities', 'Plantation & Agriculture', 'Technology & Digital',
    'Telecom & Media', 'Property & Construction', 'Manufacturing & Trade', 'Healthcare',
    'Education', 'Transport & Logistics', 'Retail & Consumer', 'Tourism & Hospitality',
    'Environment & Climate', 'Regulation & Policy', 'Other',
];
export const SENTIMENTS = ['Positive', 'Neutral', 'Negative'];
// Barcelona Principle 2: the stakeholder audience a story chiefly concerns or addresses.
export const AUDIENCES = ['Government & Regulators', 'Business & Industry', 'Investors & Markets', 'Consumers & Public', 'Civil Society & NGOs', 'Workforce & Unions', 'General public interest'];
export const METRICS = {
    volume: 'Coverage volume (articles)',
    positive_share: 'Positive share of coverage (%)',
    negative_share: 'Negative share of coverage (%)',
    net_sentiment: 'Net sentiment (-100 to +100)',
    share_of_voice: 'Share of voice (%)',
    fused_sentiment: 'Combined net sentiment, news + WhatsApp (-100 to +100)',
};

// FEEDS are no longer hardcoded. They live in the `feeds` table (migration 0022)
// so operators can add, disable and monitor sources (English, Malay, Chinese, Tamil, specialist)
// without a code deploy. Health is written back on every pull.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', laquo: '«', raquo: '»', copy: '©', reg: '®', trade: '™', eacute: 'é', egrave: 'è', agrave: 'à', ouml: 'ö', uuml: 'ü', auml: 'ä', ntilde: 'ñ' };
/** Text with HTML entities (named, decimal and hex) turned into the characters they stand for. Some feeds encode twice, so a second pass runs when an entity is left. */
export function decodeEntities(s) {
    let t = String(s ?? '');
    for (let pass = 0; pass < 2 && /&(#\d+|#x[0-9a-f]+|[a-z]+);/i.test(t); pass++) {
        t = t.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
            const k = e.toLowerCase();
            if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m; }
            return NAMED[k] ?? m;
        });
    }
    return t;
}
const decode = decodeEntities;
const unwrap = (s) => decode(s.replace(/^<!\[CDATA\[|\]\]>$/g, '').trim());
const tag = (block, name) => {
    const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
    return m ? unwrap(m[1]) : '';
};

const MY_UTC_OFFSET_SECONDS = 8 * 3600;
const FUTURE_TOLERANCE_SECONDS = 300;
/**
 * A publication time that is not in the future. Some Malaysian feeds (Berita Harian, Harian Metro) write local time (UTC+8) but label it UTC,
 * which puts their articles hours ahead of now. A time more than five minutes ahead is first tried with 8 hours taken off; if it still lies
 * ahead (a feed with a wrong clock), it becomes "now". Times that are already sensible are returned unchanged.
 */
export function correctPublished(ts, nowSeconds = Math.floor(Date.now() / 1000)) {
    if (ts <= nowSeconds + FUTURE_TOLERANCE_SECONDS) return ts;
    const local = ts - MY_UTC_OFFSET_SECONDS;
    return local <= nowSeconds + FUTURE_TOLERANCE_SECONDS ? local : nowSeconds;
}

export function parseRss(xml, limit = 10, defaultSource = 'Unknown') {
    const out = [];
    if (!xml || typeof xml !== 'string') return out;
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const block = m[1];
        const source = tag(block, 'source');
        let title = tag(block, 'title');
        if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
        const url = tag(block, 'link');
        const published = Date.parse(tag(block, 'pubDate'));
        if (!title || !url || Number.isNaN(published)) continue;
        // Extract image from media:content, enclosure, or content
        let imageUrl = '';
        const mediaMatch = block.match(/<media:content[^>]+url=["']([^"']+)["']/i) || block.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i);
        const enclosureMatch = block.match(/<enclosure[^>]+url=["']([^"']+)["'][^>]+type=["']image/i);
        const contentImg = block.match(/<img[^>]+src=["']([^"']+)["']/i);
        if (mediaMatch) imageUrl = mediaMatch[1];
        else if (enclosureMatch) imageUrl = enclosureMatch[1];
        else if (contentImg) imageUrl = contentImg[1];
        out.push({ title, url, source: source || defaultSource, publishedAt: correctPublished(Math.floor(published / 1000)), imageUrl });
        if (out.length >= limit) break;
    }
    return out;
}

export async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function extractJson(text) {
    // Remove reasoning blocks and code fences, then take the JSON object. A model that thinks aloud first may put braces in its preamble,
    // so every balanced {...} is tried, last one first, before falling back to "first { to last }".
    const cleaned = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '').trim();
    const spans = [];
    for (let i = 0; i < cleaned.length; i++) {
        if (cleaned[i] !== '{') continue;
        let depth = 0, inStr = false, esc = false;
        for (let j = i; j < cleaned.length; j++) {
            const c = cleaned[j];
            if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
            if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { spans.push([i, j + 1]); i = j; break; }
        }
    }
    for (const [x, y] of spans.reverse()) { try { const v = JSON.parse(cleaned.slice(x, y)); if (v && typeof v === 'object') return v; } catch { /* try the next one */ } }
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    if (s === -1 || e <= s) throw new Error('no JSON object');
    return JSON.parse(cleaned.slice(s, e + 1));
}

export const json = (body, status = 200, headers = {}) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
