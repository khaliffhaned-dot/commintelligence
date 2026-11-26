// The steps of collecting news, shared by the scheduled pull (functions/api/pull.js) and the queue consumer (cron-worker/src/queue.js),
// so the two ways of running them cannot drift apart. Each step takes `env` (DB, AI, ...) and does one thing.
import { parseRss, sha256 } from './intel.js';
import { classify } from './classify.js';
import { publishCoverage } from './livealerts.js';

export const TAG_BATCH = 12;
const FEED_UA = 'Mozilla/5.0 (compatible; MalaysiaIntel/1.0)';

/**
 * Reads one RSS feed and records its health on the feeds table (so a dead source is visible). Returns the articles.
 * Throws if the feed cannot be read, after recording why.
 */
export async function fetchFeed(env, feed, now, fetchFn = fetch) {
    try {
        const res = await fetchFn(feed.url, { redirect: 'follow', headers: { 'User-Agent': FEED_UA } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const items = parseRss(await res.text(), 50, feed.name).map((it) => ({ ...it, feed: feed.url }));
        await env.DB.prepare('UPDATE feeds SET last_ts = ?, last_ok = 1, last_items = ?, last_error = NULL WHERE id = ?').bind(now, items.length, feed.id).run();
        return items;
    } catch (e) {
        const msg = String((e && e.message) || e).slice(0, 120);
        await env.DB.prepare('UPDATE feeds SET last_ts = ?, last_ok = 0, last_error = ? WHERE id = ?').bind(now, msg, feed.id).run();
        throw e;
    }
}

/** Keeps the articles not stored yet (the same story is one article however many feeds carry it), inserts them untagged, returns them with their ids. */
export async function storeFresh(env, articles, now) {
    const unique = new Map();
    for (const a of articles) {
        const id = await sha256(a.url);
        if (!unique.has(id)) unique.set(id, { ...a, id });
    }
    const ids = [...unique.keys()];
    const known = new Set();
    for (let i = 0; i < ids.length; i += 90) {
        const chunk = ids.slice(i, i + 90);
        const { results } = await env.DB.prepare(`SELECT id FROM items WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all();
        results.forEach((r) => known.add(r.id));
    }
    const fresh = [...unique.values()].filter((a) => !known.has(a.id));
    if (fresh.length) {
        const stmt = env.DB.prepare(`INSERT OR IGNORE INTO items
            (id, title, url, source, published_at, fetched_at, query, classified, image_url) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`);
        for (let i = 0; i < fresh.length; i += 50) {
            await env.DB.batch(fresh.slice(i, i + 50).map((a) => stmt.bind(a.id, a.title, a.url, a.source, a.publishedAt, now, a.feed, a.imageUrl || null)));
        }
    }
    return fresh;
}

/**
 * Tags articles with sector, sentiment, audience and risk. With `ids`, only those articles (a job tags what it just stored); without,
 * the newest untagged ones up to `limit` (the backlog). A batch the model fails on is left untagged for the next run.
 */
export async function tagItems(env, { ids = null, limit = 72 } = {}) {
    let pending;
    if (ids) {
        pending = [];
        for (let i = 0; i < ids.length; i += 90) {
            const chunk = ids.slice(i, i + 90);
            const { results } = await env.DB.prepare(`SELECT id, title, url, source, published_at FROM items WHERE id IN (${chunk.map(() => '?').join(',')}) AND (classified = 0 OR audience IS NULL)`).bind(...chunk).all();
            pending.push(...results);
        }
    } else {
        ({ results: pending } = await env.DB.prepare('SELECT id, title, url, source, published_at FROM items WHERE classified = 0 OR audience IS NULL ORDER BY published_at DESC LIMIT ?').bind(limit).all());
    }
    let tagged = 0, aiFailures = 0;
    const taggedRows = []; // for live alerts (LIVE_ALERTS=on): what was just tagged, with its tags
    const taggedIds = []; // returned so the caller can archive exactly what was just tagged (functions/_lib/archive.js)
    const update = env.DB.prepare('UPDATE items SET sector = ?, sentiment = ?, audience = ?, risk = ?, risk_conf = ?, classified = 1 WHERE id = ?');
    for (let i = 0; i < pending.length; i += TAG_BATCH) {
        const batch = pending.slice(i, i + TAG_BATCH);
        try {
            const tags = await classify(env, batch.map((b) => ({ text: b.title })));
            await env.DB.batch(batch.map((it, j) => update.bind(tags[j].sector, tags[j].sentiment, tags[j].audience, tags[j].risk, tags[j].riskConf, it.id)));
            tagged += batch.length;
            batch.forEach((it, j) => taggedRows.push({ ...it, sector: tags[j].sector, sentiment: tags[j].sentiment, risk: tags[j].risk, risk_conf: tags[j].riskConf }));
            taggedIds.push(...batch.map((b) => b.id));
        } catch (e) {
            aiFailures++;
            console.error('classify failed', e && e.message);
        }
    }
    // Live alerts: one event per newly tagged article onto the K2 stream. Does nothing unless LIVE_ALERTS=on; never throws.
    if (taggedRows.length) await publishCoverage(env, taggedRows);
    return { tagged, aiFailures, taggedIds };
}
