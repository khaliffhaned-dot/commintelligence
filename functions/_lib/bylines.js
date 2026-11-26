// Reads the byline an article publishes about itself (page metadata and schema.org data), so the media list can suggest
// the journalists who actually wrote coverage, each with the article as its source. Nothing here guesses a name:
// if the page does not state a person as its author, no one is suggested.

// Wire services, desks and generic labels that appear as "author" but are not a person to pitch.
const NOT_A_PERSON = /\b(bernama|reuters|afp|associated press|xinhua|ap news|kyodo|yonhap|bloomberg|business times|the star|new straits times|nst|malay mail|free malaysia today|fmt|berita harian|harian metro|utusan|kosmo|sinar harian|the sun|the vibes|borneo post|malaysiakini|astro awani|awani|sin chew|china press|oriental daily|guang ming|makkal osai|tamil nesan|staff|desk|team|reporters?|editors?|editorial|correspondents?|admin|administrator|webmaster|newsroom|wire|agencies|agency|contributors?|guest|columnist|press release|media|news|online|digital|pr newswire|sponsored|partner content|brandinsider)\b/i;
const URLISH = /(https?:|www\.|\.com|\.my|@|\/)/i;

/** True when the text reads as a person's name rather than an outlet, desk, wire or handle. */
export function isPersonName(raw) {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (s.length < 3 || s.length > 60 || URLISH.test(s) || /\d/.test(s) || NOT_A_PERSON.test(s)) return false;
    if (/[㐀-鿿]/.test(s)) return /^[㐀-鿿·\s]{2,6}$/.test(s); // a Chinese name in characters
    if (/[஀-௿]/.test(s)) return s.split(' ').length <= 5; // Tamil script
    const words = s.split(' ');
    if (words.length < 2 || words.length > 6) return false; // a single word is usually a handle or a desk
    return words.every((w) => /^[\p{L}][\p{L}'’.\-]*$/u.test(w));
}

/** Tidies a byline: "By Aina Rahman" -> "Aina Rahman"; splits "A and B" / "A, B". */
function splitNames(raw) {
    return String(raw || '').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/^\s*(by|oleh|oleh:|by:)\s+/i, '')
        .split(/\s*(?:,|;|\band\b|\bdan\b|&|\|)\s*/i).map((x) => x.trim()).filter(Boolean);
}

/** "MOHD RIDZAUDDIN ROSLAN" -> "Mohd Ridzauddin Roslan"; names already in mixed case are left as written. */
export const tidyCase = (s) => (s === s.toUpperCase() && /\p{Lu}/u.test(s) ? s.toLowerCase().replace(/(^|[\s'’\-])(\p{L})/gu, (m, p, c) => p + c.toUpperCase()) : s);

const attr = (tag, name) => { const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i')); return m ? (m[2] ?? m[3] ?? '') : null; };
const META_KEYS = new Set(['author', 'article:author', 'parsely-author', 'sailthru.author', 'dc.creator', 'byl']);

function fromJsonLd(html) {
    const out = [];
    for (const m of html.matchAll(/<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        let data; try { data = JSON.parse(m[1].trim()); } catch { continue; }
        const walk = (n, depth = 0) => {
            if (!n || depth > 6) return;
            if (Array.isArray(n)) return n.forEach((x) => walk(x, depth + 1));
            if (typeof n !== 'object') return;
            if (n.author) {
                const a = Array.isArray(n.author) ? n.author : [n.author];
                for (const x of a) {
                    if (typeof x === 'string') out.push({ name: x });
                    else if (x && typeof x === 'object' && (!x['@type'] || /person/i.test(String(x['@type'])))) out.push({ name: x.name, email: x.email, url: x.url });
                }
            }
            if (n['@graph']) walk(n['@graph'], depth + 1);
        };
        walk(data);
    }
    return out;
}

/**
 * The people an article names as its authors. `host` is the outlet's own host name: an email address is kept only when it is
 * published on the page, on the outlet's own domain, and its local part matches the journalist's name.
 */
export function extractBylines(html, { host = '' } = {}) {
    const text = String(html || '').slice(0, 800_000);
    const found = [];
    for (const tag of text.match(/<meta\b[^>]*>/gi) || []) {
        const key = (attr(tag, 'name') || attr(tag, 'property') || '').toLowerCase();
        if (META_KEYS.has(key)) found.push({ name: attr(tag, 'content') || '' });
    }
    found.push(...fromJsonLd(text));
    const domain = String(host).toLowerCase().replace(/^www\./, '');
    const emails = domain ? [...new Set((text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []).map((e) => e.toLowerCase()))].filter((e) => e.endsWith('@' + domain) || e.endsWith('.' + domain)) : [];
    const people = new Map();
    for (const f of found) {
        for (const name of splitNames(f.name)) {
            if (!isPersonName(name)) continue;
            const key = name.toLowerCase();
            if (!people.has(key)) people.set(key, { name: tidyCase(name), email: null });
            const p = people.get(key);
            const tokens = key.split(/\s+/).filter((t) => t.length >= 3);
            const own = [f.email, ...emails].map((e) => String(e || '').replace(/^mailto:/i, '').toLowerCase()).find((e) => e && emails.includes(e) && tokens.some((t) => e.split('@')[0].includes(t)));
            if (own && !p.email) p.email = own;
        }
    }
    return [...people.values()];
}

/** Only ordinary public web addresses are fetched. */
export function fetchableUrl(raw) {
    try {
        const u = new URL(String(raw || '').replace(/&#0?38;|&amp;/g, '&'));
        if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
        const h = u.hostname.toLowerCase();
        if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':')) return null;
        for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
        return u;
    } catch { return null; }
}
