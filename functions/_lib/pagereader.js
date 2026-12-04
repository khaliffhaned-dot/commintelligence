// Page reader: headlines from public pages that have no feed (an outlet's section page, a public forum's latest-topics page).
// Only addresses on YOUR allow-list (PAGE_SOURCES) are read. Each page's robots.txt is honoured, the request says who it is, and a page that
// answers with a block, a login or a challenge is left alone: nothing here tries to get around one. Plain fetch first; Cloudflare's Browser Run
// renders the page only when it holds too few headlines (it needs JavaScript).
import { linksFrom, outletOf } from './emailintake.js';
import { matches, watchTerms } from './livesources.js';
import { storeFresh, tagItems } from './ingest.js';
import { archiveItems } from './archive.js';

export const READER_UA = 'PRVAiL-PageReader/1.0 (+https://peranti.app)';
const MIN_LINKS = 3;
const ROBOTS_TTL = 6 * 3600;

/** The allow-listed pages, from PAGE_SOURCES (comma separated, https only), at most 20. */
export const pageSources = (env) => String((env && env.PAGE_SOURCES) || '').split(',').map((s) => s.trim()).filter((s) => { try { return new URL(s).protocol === 'https:'; } catch { return false; } }).slice(0, 20);

/** Does this robots.txt allow our reader to fetch the path? Handles User-agent groups, Allow/Disallow, * and $; the longest matching rule wins. */
export function robotsAllows(txt, path, agent = 'prvail-pagereader') {
    const groups = []; let cur = null, lastWasAgent = false;
    for (const raw of String(txt || '').split(/\r?\n/)) {
        const line = raw.replace(/#.*/, '').trim(); const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/); if (!m) continue;
        const k = m[1].toLowerCase(), v = m[2].trim();
        if (k === 'user-agent') { if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasAgent = true; continue; }
        lastWasAgent = false;
        if (cur && (k === 'allow' || k === 'disallow')) cur.rules.push({ allow: k === 'allow', pat: v });
    }
    const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.includes(a)));
    const use = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
    let best = null;
    for (const g of use) for (const r of g.rules) {
        if (!r.pat) continue;
        const re = new RegExp('^' + r.pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
        if (re.test(path) && (!best || r.pat.length > best.pat.length)) best = r;
    }
    return !best || best.allow;
}

export async function robotsOk(env, url, fetchFn) {
    const u = new URL(url); const key = 'robots:' + u.host;
    let txt = env.CACHE ? await env.CACHE.get(key).catch(() => null) : null;
    if (txt === null) {
        try { const r = await fetchFn(u.origin + '/robots.txt', { headers: { 'User-Agent': READER_UA } }); txt = r.ok ? (await r.text()).slice(0, 100000) : ''; } catch { txt = ''; }
        if (env.CACHE) await env.CACHE.put(key, txt, { expirationTtl: ROBOTS_TTL }).catch(() => {});
    }
    return robotsAllows(txt, u.pathname + u.search);
}

const blocked = (res, text) => res.status === 401 || res.status === 403 || res.status === 429 || /cf-chl|captcha|are you human|enable javascript and cookies/i.test(String(text).slice(0, 6000));

/** The headline links of one allow-listed page that mention a watched term. Throws on a network error (the queue retries). */
export async function readPage(env, url, { fetchFn = fetch, now = Math.floor(Date.now() / 1000) } = {}) {
    if (!pageSources(env).includes(url)) return { skipped: 'not on the allow-list' };
    if (!(await robotsOk(env, url, fetchFn))) return { skipped: 'robots.txt does not allow it' };
    const res = await fetchFn(url, { headers: { 'User-Agent': READER_UA, Accept: 'text/html' }, redirect: 'follow' });
    let html = res.ok ? await res.text() : '';
    if (blocked(res, html)) return { skipped: 'the site asked not to be read (HTTP ' + res.status + ')' };
    const host = new URL(url).host;
    const take = (h) => linksFrom({ html: h, base: url, sameHost: host });
    let links = take(html), rendered = false;
    if (links.length < MIN_LINKS && env.BROWSER && typeof env.BROWSER.quickAction === 'function') {
        const r = await env.BROWSER.quickAction('content', { url });
        const body = r && typeof r.text === 'function' ? await r.text() : String(r || '');
        let page = body; try { const j = JSON.parse(body); page = j.result || j.html || body; } catch { /* the body was HTML itself */ }
        if (!blocked({ status: 200 }, page)) { links = take(page); rendered = true; }
    }
    const terms = await watchTerms(env);
    const articles = links.filter((l) => matches(l.title, terms)).map((l) => ({ title: l.title, url: l.url, source: outletOf(l.url), publishedAt: now, feed: 'page' }));
    return { found: links.length, articles, rendered };
}

/** Reads a page and stores, tags and archives what mentions a watched term. */
export async function ingestPage(env, url, opts = {}) {
    const now = opts.now || Math.floor(Date.now() / 1000);
    const r = await readPage(env, url, opts);
    if (!r.articles || !r.articles.length) return { page: url, ...r, articles: undefined, added: 0 };
    const fresh = await storeFresh(env, r.articles, now);
    const { tagged, taggedIds } = fresh.length ? await tagItems(env, { ids: fresh.map((f) => f.id) }) : { tagged: 0, taggedIds: [] };
    await archiveItems(env, taggedIds);
    return { page: url, found: r.found, rendered: r.rendered, added: fresh.length, tagged };
}
