import { fetchSite, decode } from './site.js';
import { route } from './ai-router.js';
import { replyOf } from './tag-routing.js';
import { extractJson } from './intel.js';

const UA = 'PRVAILBot/1.0 (client research)';
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const strip = (h) => decode(String(h || '').replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '));

/** Plain text of a page: title, description, headings, then the body, capped. */
export function pageText(html) {
    const h = String(html || '');
    const pick = (re) => { const m = re.exec(h); return m ? clip(decode(m[1]), 300) : ''; };
    const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const desc = pick(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]*content=["']([^"']*)["']/i);
    const heads = (h.match(/<h[12][^>]*>[\s\S]*?<\/h[12]>/gi) || []).slice(0, 12).map((x) => clip(strip(x), 120)).filter(Boolean);
    return clip([title, desc, ...heads, strip(h)].filter(Boolean).join(' | '), 3500);
}

/** Headlines from a news RSS feed: { title, link, source, date }. */
export function parseNewsRss(xml) {
    const out = [];
    for (const m of String(xml || '').matchAll(/<item\b[\s\S]*?<\/item>/gi)) {
        const it = m[0];
        const g = (tag) => { const r = new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${tag}>`, 'i').exec(it); return r ? clip(decode(r[1].replace(/<[^>]+>/g, ' ')), 300) : ''; };
        const title = g('title'), link = g('link');
        if (title && /^https?:\/\//i.test(link)) out.push({ title, link, source: g('source'), date: g('pubDate') });
        if (out.length >= 12) break;
    }
    return out;
}

async function getText(url, fetchFn, ms = 8000) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
    try {
        const r = await fetchFn(url, { signal: ctl.signal, headers: { 'User-Agent': UA, Accept: 'application/json,application/rss+xml,text/xml,*/*' } });
        return r.ok ? (await r.text()).slice(0, 300000) : '';
    } catch { return ''; } finally { clearTimeout(t); }
}

/** Gathers what is public about the client. Every part is optional: whatever cannot be read is simply left out. */
export async function gather({ name, website }, fetchFn = fetch) {
    const q = encodeURIComponent('"' + name + '"');
    const wikiSearch = `https://en.wikipedia.org/w/api.php?action=opensearch&limit=1&format=json&search=${encodeURIComponent(name)}`;
    const [site, news, wik] = await Promise.all([
        website ? fetchSite(website, fetchFn).then((r) => ({ url: r.finalUrl, text: pageText(r.html) })).catch(() => null) : null,
        getText(`https://news.google.com/rss/search?q=${q}&hl=en-MY&gl=MY&ceid=MY:en`, fetchFn).then(parseNewsRss),
        getText(wikiSearch, fetchFn).then(async (t) => {
            let title = ''; try { title = (JSON.parse(t)[1] || [])[0] || ''; } catch { /* none */ }
            if (!title) return null;
            const s = await getText('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')), fetchFn);
            try { const j = JSON.parse(s); return j && j.extract ? { title: j.title, text: clip(j.extract, 1500), url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || '' } : null; } catch { return null; }
        }),
    ]);
    return { site, news, wiki: wik };
}

export const KINDS = ['company', 'person', 'political party', 'NGO', 'government body', 'other'];

export function researchPrompt(name, website, orgName, found) {
    const parts = [];
    if (found.site) parts.push(`FROM THE OWN WEBSITE (${found.site.url}):\n${found.site.text}`);
    if (found.wiki) parts.push(`FROM WIKIPEDIA (${found.wiki.title}):\n${found.wiki.text}`);
    if (found.news.length) parts.push('RECENT PUBLIC HEADLINES:\n' + found.news.map((n, i) => `${i + 1}. ${n.title}${n.source ? ' (' + n.source + ')' : ''}`).join('\n'));
    return `You research an organisation or person for the communications team at ${orgName || 'a PR agency'} in Malaysia. The client is "${name}" (${website}). Use ONLY the material below. If it does not say something, leave it out; never invent facts, people, numbers or dates.

${parts.join('\n\n') || '(Nothing could be read online.)'}

Return JSON: { "kind": one of ${JSON.stringify(KINDS)}, "summary": "2-3 sentences on who they are and what they do", "people": ["named leaders or spokespeople found above"], "alsoKnownAs": ["other names or spellings found above"], "topics": ["what the public coverage is about, from the headlines"], "watch": ["5-8 search terms worth monitoring for this client (names, brands, products, leaders)"], "risks": ["1-3 reputation sensitivities visible in the material, or an empty list"] }`;
}

const list = (v, n, len = 80) => (Array.isArray(v) ? v : []).map((x) => clip(x, len)).filter(Boolean).slice(0, n);

export function cleanResearch(parsed, found) {
    const p = parsed && typeof parsed === 'object' ? parsed : {};
    const kind = KINDS.includes(p.kind) ? p.kind : 'other';
    const sources = [];
    if (found.site) sources.push({ label: 'Own website', url: found.site.url });
    if (found.wiki && found.wiki.url) sources.push({ label: 'Wikipedia', url: found.wiki.url });
    for (const n of found.news.slice(0, 8)) sources.push({ label: n.title.slice(0, 120), url: n.link, source: n.source || '' });
    return { kind, summary: clip(p.summary, 600), people: list(p.people, 8), alsoKnownAs: list(p.alsoKnownAs, 8), topics: list(p.topics, 6, 100), watch: list(p.watch, 8), risks: list(p.risks, 3, 160), sources, read: { site: !!found.site, wiki: !!found.wiki, headlines: found.news.length } };
}

export async function research(env, { name, website, orgName, orgId }, fetchFn = fetch) {
    const found = await gather({ name, website }, fetchFn);
    if (!found.site && !found.wiki && !found.news.length) return { empty: true };
    const { result, model } = await route(env, 'text.insights', { messages: [{ role: 'user', content: researchPrompt(name, website, orgName, found) }], temperature: 0.2, max_tokens: 900 }, { orgId });
    const raw = replyOf(result);
    let parsed = raw && typeof raw === 'object' ? raw : null;
    if (!parsed) { try { parsed = extractJson(String(raw || '')); } catch { parsed = null; } }
    if (!parsed) throw new Error('The AI did not return a profile.');
    return { empty: false, model: model || null, result: cleanResearch(parsed, found) };
}
