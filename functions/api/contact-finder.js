import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { extractBylines, fetchableUrl } from '../_lib/bylines.js';

// Find journalists from coverage: reads the byline each recent article publishes and suggests the people who wrote it,
// with that article as the source. Nothing is added to the media list here; the person reviews and adds.
// GET  /api/contact-finder                               -> { sources, sectors }  (outlets and beats in stored coverage)
// POST /api/contact-finder  { source?, sector?, q?, days? } -> { suggestions, scanned, named, unnamed, failed }
const SCAN = 16;            // articles read per search
const PARALLEL = 4;
const TIMEOUT_MS = 8000;
const MAX_BYTES = 700_000;
const SEARCHES_PER_HOUR = 30;
const CACHE_DAYS = 14;      // a published byline does not change, so each article is read once a fortnight at most

export async function onRequestGet({ env }) {
    const since = Math.floor(Date.now() / 1000) - 90 * 86400;
    const [sources, sectors] = await Promise.all([
        env.DB.prepare('SELECT source, COUNT(*) AS n FROM items WHERE published_at >= ? AND source IS NOT NULL GROUP BY source ORDER BY n DESC LIMIT 80').bind(since).all(),
        env.DB.prepare("SELECT sector, COUNT(*) AS n FROM items WHERE published_at >= ? AND sector IS NOT NULL AND sector <> '' GROUP BY sector ORDER BY n DESC LIMIT 40").bind(since).all(),
    ]);
    return json({ sources: sources.results, sectors: sectors.results }, 200, { 'Cache-Control': 'private, max-age=300' });
}

async function readCapped(res) {
    const reader = res.body && res.body.getReader();
    if (!reader) return '';
    const chunks = []; let size = 0;
    while (size < MAX_BYTES) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); size += value.length; }
    try { await reader.cancel(); } catch { /* already closed */ }
    const all = new Uint8Array(Math.min(size, MAX_BYTES)); let at = 0;
    for (const c of chunks) { const part = c.subarray(0, Math.min(c.length, all.length - at)); all.set(part, at); at += part.length; if (at >= all.length) break; }
    return new TextDecoder().decode(all);
}

/** The bylines of one stored article: from the KV cache, or by reading the page once. */
async function bylinesFor(env, item) {
    const key = `byline:${item.id}`;
    if (env.CACHE) { try { const hit = await env.CACHE.get(key, 'json'); if (hit) return hit; } catch { /* read through */ } }
    const url = fetchableUrl(item.url);
    if (!url) return { failed: true };
    let out;
    try {
        const res = await fetch(url.href, { redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PRVAIL/1.0; +https://peranti.app)', Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-MY,en;q=0.9,ms;q=0.8' } });
        if (res.status === 401 || res.status === 403 || res.status === 429) return { failed: true, refused: true }; // the outlet blocks automated reading; we do not work around that
        if (!res.ok || !/html/i.test(res.headers.get('Content-Type') || 'text/html')) return { failed: true };
        out = { people: extractBylines(await readCapped(res), { host: new URL(res.url || url.href).hostname }) };
    } catch { return { failed: true }; }
    if (env.CACHE) { try { await env.CACHE.put(key, JSON.stringify(out), { expirationTtl: CACHE_DAYS * 86400 }); } catch { /* best effort */ } }
    return out;
}

export async function onRequestPost({ request, env, data }) {
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const source = String(b.source || '').trim().slice(0, 120), sector = String(b.sector || '').trim().slice(0, 80), q = String(b.q || '').trim().slice(0, 80);
    if (!(await allowAttempt(env, `contact-finder:${orgId}`, SEARCHES_PER_HOUR, 3600))) return json({ error: `Search limit reached (${SEARCHES_PER_HOUR} an hour). Try again later.` }, 429);
    const days = Math.min(Math.max(parseInt(b.days, 10) || 30, 1), 180);
    const where = ['published_at >= ?'], args = [Math.floor(Date.now() / 1000) - days * 86400];
    if (source) { where.push('source = ?'); args.push(source); }
    if (sector) { where.push('sector = ?'); args.push(sector); }
    if (q) { where.push("title LIKE ? ESCAPE '\\'"); args.push('%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%'); }
    const { results: items } = await env.DB.prepare(`SELECT id, title, url, source, sector, published_at FROM items WHERE ${where.join(' AND ')} ORDER BY published_at DESC LIMIT ?`).bind(...args, SCAN).all();

    const read = [];
    for (let i = 0; i < items.length; i += PARALLEL) read.push(...(await Promise.all(items.slice(i, i + PARALLEL).map(async (it) => ({ it, r: await bylinesFor(env, it) })))));

    const have = new Set((await env.DB.prepare('SELECT name, outlet FROM contacts WHERE org_id = ?').bind(orgId).all()).results.map((c) => `${String(c.name).toLowerCase()}|${String(c.outlet || '').toLowerCase()}`));
    const byPerson = new Map();
    let named = 0, unnamed = 0, failed = 0, refused = 0;
    const refusedBy = new Set();
    for (const { it, r } of read) {
        if (r.refused) { refused++; refusedBy.add(it.source || ''); continue; }
        if (r.failed) { failed++; continue; }
        if (!r.people.length) { unnamed++; continue; }
        named++;
        for (const p of r.people) {
            const k = `${p.name.toLowerCase()}|${String(it.source || '').toLowerCase()}`;
            if (!byPerson.has(k)) byPerson.set(k, { name: p.name, outlet: it.source || '', email: null, sectors: {}, articles: [], inList: have.has(k) });
            const s = byPerson.get(k);
            if (p.email && !s.email) s.email = p.email;
            if (it.sector) s.sectors[it.sector] = (s.sectors[it.sector] || 0) + 1;
            s.articles.push({ title: it.title, url: fetchableUrl(it.url)?.href || it.url, publishedAt: it.published_at });
        }
    }
    const suggestions = [...byPerson.values()].map(({ sectors, ...s }) => ({ ...s, beat: Object.entries(sectors).sort((a, b) => b[1] - a[1])[0]?.[0] || null }))
        .sort((a, b) => Number(a.inList) - Number(b.inList) || b.articles.length - a.articles.length || a.name.localeCompare(b.name));
    return json({ suggestions, scanned: items.length, named, unnamed, failed, refused, refusedBy: [...refusedBy].filter(Boolean) }, 200, { 'Cache-Control': 'no-store' });
}
