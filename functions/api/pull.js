import { parseRss, sha256, json } from '../_lib/intel.js';
import { classify } from '../_lib/classify.js';
import { embedPending } from '../_lib/semantic.js';
import { track } from '../_lib/metrics.js';
import { gnewsConfigured, fetchGNews } from '../_lib/gnews.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';

const COOLDOWN_SECONDS = 60;
const MAX_CLASSIFY_PER_PULL = 72;
const BATCH = 12;
const GNEWS_COOLDOWN_SECONDS = 5400;

export async function onRequestPost({ request, env, data }) {
    if (!(data && data.cron)) {
        const denied = requireOwner(data);
        if (denied) return denied;
    }
    if (!env.DB || !env.AI) return json({ error: 'Missing D1 (DB) or Workers AI (AI) binding.' }, 500);

    const now = Math.floor(Date.now() / 1000);
    const last = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_pull'").first();
    const age = last ? now - Number(last.value) : Infinity;
    if (age < COOLDOWN_SECONDS) {
        return json({ skipped: true, nextPullInSeconds: Math.ceil(COOLDOWN_SECONDS - age) });
    }
    await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('last_pull', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(String(now)).run();

    // Load active feeds from D1 (migration 0022). Hardcoded FEEDS removed so operators can manage sources without deploy.
    const { results: dbFeeds } = await env.DB.prepare(
        'SELECT id, name, url FROM feeds WHERE active = 1 ORDER BY name'
    ).all();

    if (!dbFeeds.length) {
        return json({ ok: true, warning: 'No active feeds configured. Add sources via /api/feeds.', fetchedFeeds: 0, newItems: 0 });
    }

    // Fetch every active feed; record health directly on the feeds table so dead sources are visible.
    const feedResults = await Promise.allSettled(dbFeeds.map(async (f) => {
        try {
            const res = await fetch(f.url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MalaysiaIntel/1.0)' } });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const items = parseRss(await res.text(), 50, f.name).map((it) => ({ ...it, feed: f.url }));
            await env.DB.prepare(
                'UPDATE feeds SET last_ts = ?, last_ok = 1, last_items = ?, last_error = NULL WHERE id = ?'
            ).bind(now, items.length, f.id).run();
            return items;
        } catch (e) {
            const msg = String(e && e.message || e).slice(0, 120);
            await env.DB.prepare(
                'UPDATE feeds SET last_ts = ?, last_ok = 0, last_error = ? WHERE id = ?'
            ).bind(now, msg, f.id).run();
            throw e;
        }
    }));

    const failed = feedResults.filter((r) => r.status === 'rejected');
    const feedErrorSamples = [...new Set(failed.map((r) => String(r.reason && r.reason.message)))].slice(0, 3);
    const articles = feedResults.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));

    let gnews = { configured: false };
    if (gnewsConfigured(env)) {
        const lg = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_gnews'").first();
        if (lg && now - Number(lg.value) < GNEWS_COOLDOWN_SECONDS) {
            gnews = { configured: true, skipped: true, nextInSeconds: GNEWS_COOLDOWN_SECONDS - (now - Number(lg.value)) };
        } else {
            await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('last_gnews', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(now)).run();
            const g = await fetchGNews(env);
            articles.push(...g.articles);
            gnews = { configured: true, found: g.articles.length, filteredOut: g.filteredOut, errors: g.errors };
        }
    }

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
            (id, title, url, source, published_at, fetched_at, query, classified) VALUES (?, ?, ?, ?, ?, ?, ?, 0)`);
        for (let i = 0; i < fresh.length; i += 50) {
            await env.DB.batch(fresh.slice(i, i + 50).map((a) => stmt.bind(a.id, a.title, a.url, a.source, a.publishedAt, now, a.feed)));
        }
    }

    const { results: pending } = await env.DB.prepare(
        'SELECT id, title FROM items WHERE classified = 0 OR audience IS NULL ORDER BY published_at DESC LIMIT ?').bind(MAX_CLASSIFY_PER_PULL).all();
    let tagged = 0, aiFailures = 0;
    const update = env.DB.prepare('UPDATE items SET sector = ?, sentiment = ?, audience = ?, risk = ?, risk_conf = ?, classified = 1 WHERE id = ?');
    for (let i = 0; i < pending.length; i += BATCH) {
        const batch = pending.slice(i, i + BATCH);
        try {
            const tags = await classify(env, batch.map((b) => ({ text: b.title })));
            await env.DB.batch(batch.map((it, j) => update.bind(tags[j].sector, tags[j].sentiment, tags[j].audience, tags[j].risk, tags[j].riskConf, it.id)));
            tagged += batch.length;
        } catch (e) {
            aiFailures++;
            console.error('classify failed', e && e.message);
        }
    }
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM items WHERE classified = 0 OR audience IS NULL').first();

    let embedded = 0, embedError = null;
    try { embedded = await embedPending(env); } catch (e) { embedError = String((e && e.message) || e).slice(0, 120); console.error('embedding failed', embedError); }
    track(env, 'pull', [], [fresh.length, tagged, embedded, failed.length, aiFailures], data && data.auth ? data.auth.org.id : 'system');
    if (data && data.auth) await auditAs(env, data, request, 'news.pull', null, `${fresh.length} new articles from ${dbFeeds.length - failed.length}/${dbFeeds.length} feeds`);

    return json({
        ok: true,
        fetchedFeeds: dbFeeds.length - failed.length,
        failedFeeds: failed.length,
        totalActiveFeeds: dbFeeds.length,
        gnews,
        feedErrorSamples,
        newItems: fresh.length,
        tagged,
        untaggedRemaining: left.n,
        embedded,
        embedError,
        aiFailures,
    });
}
