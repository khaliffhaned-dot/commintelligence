import { json } from '../_lib/intel.js';
import { computeObjective } from '../_lib/measure.js';
import { sharedCache } from '../_lib/cache.js';
import { clientScope } from '../_lib/clientaccess.js';
import { clusterHeadlines } from '../_lib/cluster.js';

// GET /api/overview -> everything the Dashboard screen needs, from real stored coverage.
export async function onRequestGet({ env, data }) {
    // The news numbers are the same for every organisation, so they are cached briefly; objectives are the organisation's own and stay live.
    const shared = await sharedCache(env, 'overview', () => computeShared(env));
    const sc = clientScope(data.auth);
    const objectivesRaw = await env.DB.prepare(`SELECT * FROM objectives WHERE org_id = ? AND ${sc.clause}`).bind(data.auth.org.id, ...sc.args).all().then((r) => r.results);
    const objectives = await Promise.all(objectivesRaw.map(async (o) => ({ ...o, ...(await computeObjective(env.DB, o)) })));
    return json({
        ...shared,
        objectives: { total: objectives.length, met: objectives.filter((o) => o.status === 'Met').length, behind: objectives.filter((o) => o.status === 'Behind').length },
    }, 200, { 'Cache-Control': 'no-store' });
}

async function computeShared(env) {
    const now = Math.floor(Date.now() / 1000);
    const d1 = now - 86400, d2 = now - 2 * 86400, d7 = now - 7 * 86400;
    const one = (sql, ...a) => env.DB.prepare(sql).bind(...a).first();
    const all = (sql, ...a) => env.DB.prepare(sql).bind(...a).all().then((r) => r.results);

    const since = await one('SELECT MIN(fetched_at) AS t FROM items');
    const [last24, prev24, mix, trend, sectors, latest, sources, lastPull, quality, topVoices] = await Promise.all([
        one('SELECT COUNT(*) AS n FROM items WHERE published_at >= ?', d1),
        one('SELECT COUNT(*) AS n FROM items WHERE published_at >= ? AND published_at < ?', d2, d1),
        all("SELECT sentiment, COUNT(*) AS n FROM items WHERE published_at >= ? AND classified = 1 GROUP BY sentiment", d7),
        all("SELECT date(published_at, 'unixepoch') AS day, COUNT(*) AS n, SUM(CASE WHEN sentiment='Positive' THEN 1 ELSE 0 END) AS pos, SUM(CASE WHEN sentiment='Negative' THEN 1 ELSE 0 END) AS neg FROM items WHERE published_at >= ? AND classified = 1 GROUP BY day ORDER BY day", d7),
        all("SELECT sector, sentiment, COUNT(*) AS n FROM items WHERE published_at >= ? AND classified = 1 AND sector IS NOT NULL GROUP BY sector, sentiment", d7),
        // Fetch a generous slice so near-duplicate wire stories can be grouped before we keep the newest ten.
        all('SELECT title, url, source, published_at AS publishedAt, sector, sentiment, image_url AS imageUrl FROM items ORDER BY published_at DESC LIMIT 60'),
        all('SELECT source, COUNT(*) AS n FROM items WHERE published_at >= ? GROUP BY source ORDER BY n DESC LIMIT 6', d7),
        one("SELECT value FROM meta WHERE key = 'last_pull'"),
        one('SELECT COUNT(*) AS total, SUM(classified) AS tagged FROM items WHERE published_at >= ?', d7),
        all("SELECT source, sector, COUNT(*) AS n FROM items WHERE published_at >= ? AND source IS NOT NULL AND sector IS NOT NULL GROUP BY source, sector ORDER BY n DESC LIMIT 20", d7),
    ]);

    return ({
        generatedAt: now,
        collectingSince: since && since.t ? since.t : null,
        articles24h: last24.n,
        articlesPrev24h: prev24.n,
        sentimentMix: Object.fromEntries(['Positive', 'Neutral', 'Negative'].map((s) => [s, (mix.find((r) => r.sentiment === s) || {}).n || 0])),
        trendDays: 7, // the trend chart and the sentiment numbers both cover this many days, so the screen's "last 7 days" label is honest
        trend, sectors, sources, topVoices,
        latest: clusterHeadlines(latest).slice(0, 10),
        lastPull: lastPull ? Number(lastPull.value) : null,
        quality: { total: quality.total, tagged: quality.tagged || 0 },
    });
}
