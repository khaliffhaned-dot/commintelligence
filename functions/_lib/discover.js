// Finds more sources to read. An AI model suggests well-known Malaysian news sites, blogs, forums and community pages; each suggestion is then
// CHECKED by the server: the site must be public, its robots.txt must allow us, and it must publish a real RSS or Atom feed with items.
// Only checked feeds are offered, and a person adds them. The AI never adds a source itself, and a made-up address simply fails the check.
import { route } from './ai-router.js';
import { extractJson } from './intel.js';
import { replyOf } from './tag-routing.js';
import { isPublicHost } from './site.js';
import { READER_UA, robotsOk } from './pagereader.js';

// Sites that forbid reading or need a login: never suggested, never fetched.
const OFF_LIMITS = /(^|\.)(linkedin|facebook|fb|instagram|tiktok|twitter|x|whatsapp|t)\.(com|me)$/i;
const KINDS = ['news', 'blog', 'forum', 'community', 'press', 'government', 'other'];

export function suggestionPrompt(focus, have) {
    return `You help a Malaysian communications team find more public sources to monitor. List up to 20 real, well-known websites that publish Malaysian news, analysis, blogs, forums, community discussion, press releases or official announcements${focus ? ', with a focus on: ' + String(focus).slice(0, 120) : ''}. Include English, Bahasa Malaysia, Chinese and Tamil outlets. Only give sites you are confident exist. Give the home page address only (https). Do not include LinkedIn, Facebook, Instagram, TikTok or X. Do not repeat these hosts: ${have.slice(0, 40).join(', ') || 'none'}.
Return only JSON: {"sites":[{"name":"...","url":"https://...","kind":"news|blog|forum|community|press|government|other"}]}`;
}

/** The AI's suggestions, cleaned: https public hosts only, no off-limits sites, no repeats, no hosts already read. */
export async function suggestSites(env, focus, haveHosts, orgId) {
    const { result } = await route(env, 'text.insights', { messages: [{ role: 'user', content: suggestionPrompt(focus, haveHosts) }], max_tokens: 1800 }, { orgId, cacheTtl: 0 });
    const raw = replyOf(result);
    let obj = raw && typeof raw === 'object' ? raw : null;
    if (!obj) { try { obj = extractJson(String(raw || '')); } catch { obj = null; } }
    const seen = new Set(haveHosts), out = [];
    for (const s of Array.isArray(obj && obj.sites) ? obj.sites : []) {
        let u; try { u = new URL(String(s && s.url)); } catch { continue; }
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443') || !isPublicHost(host) || OFF_LIMITS.test(host) || seen.has(host)) continue;
        seen.add(host);
        out.push({ name: String((s && s.name) || host).replace(/\s+/g, ' ').trim().slice(0, 80), url: u.origin + '/', host, kind: KINDS.includes(s && s.kind) ? s.kind : 'other' });
        if (out.length >= 20) break;
    }
    return out;
}

const COMMON = ['/feed', '/feed/', '/rss', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml'];
const LINK_TAG = /<link\b[^>]*>/gi;

/** Feed addresses a page points to with <link rel="alternate" type="application/rss+xml">, resolved against the page. */
export function feedLinks(html, base) {
    const out = [];
    for (const tag of String(html || '').slice(0, 200000).match(LINK_TAG) || []) {
        if (!/rel=["']?alternate/i.test(tag) || !/type=["']?application\/(rss|atom)\+xml/i.test(tag)) continue;
        const m = /href=["']([^"']+)["']/i.exec(tag);
        if (!m) continue;
        try { out.push(new URL(m[1].replace(/&amp;/g, '&'), base).href); } catch { /* skip */ }
    }
    return out;
}

/** Is this text a real feed? Returns { title, items } or null. */
export function readFeedText(text) {
    const t = String(text || '').slice(0, 400000);
    if (!/<(rss|feed|rdf:RDF)\b/i.test(t)) return null;
    const items = (t.match(/<(item|entry)\b/gi) || []).length;
    if (!items) return null;
    const m = /<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i.exec(t);
    return { title: m ? m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 100) : '', items };
}

/** Looks for a working feed on a site. Returns { feedUrl, title, items } or { reason }. Never throws. */
export async function findFeed(env, siteUrl, fetchFn = fetch) {
    const get = (url) => fetchFn(url, { headers: { 'User-Agent': READER_UA, Accept: 'text/html,application/xml,application/rss+xml,*/*' }, redirect: 'follow', signal: AbortSignal.timeout(6000) });
    try {
        const origin = new URL(siteUrl).origin;
        if (!(await robotsOk(env, siteUrl, fetchFn))) return { reason: 'robots.txt does not allow reading' };
        const home = await get(siteUrl);
        if (home.status === 401 || home.status === 403 || home.status === 429) return { reason: 'the site blocks automated readers (HTTP ' + home.status + ')' };
        const html = home.ok ? await home.text() : '';
        const tried = new Set(), cands = [...feedLinks(html, home.url || siteUrl), ...COMMON.map((p) => origin + p)];
        for (const c of cands) {
            if (tried.size >= 5) break;
            let u; try { u = new URL(c); } catch { continue; }
            if (u.protocol !== 'https:' || !isPublicHost(u.hostname) || tried.has(u.href)) continue;
            tried.add(u.href);
            if (!(await robotsOk(env, u.href, fetchFn))) continue;
            try {
                const r = await get(u.href);
                if (!r.ok) continue;
                const f = readFeedText(await r.text());
                if (f) return { feedUrl: u.href, title: f.title, items: f.items };
            } catch { /* try the next */ }
        }
        return { reason: 'no working RSS or Atom feed found' };
    } catch (e) { return { reason: 'the site could not be reached' }; }
}
