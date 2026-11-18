import { json } from '../_lib/intel.js';
import { REGIONS } from '../_lib/states.js';
import { sharedCache } from '../_lib/cache.js';

// GET /api/regions?days=7 -> real coverage counts per state, from headlines that name the state.
export async function onRequestGet({ request, env }) {
    const days = Math.min(Math.max(parseInt(new URL(request.url).searchParams.get('days') || '7', 10) || 7, 1), 90);
    return json(await sharedCache(env, 'regions:' + days, () => compute(env, days)), 200, { 'Cache-Control': 'no-store' });
}

async function compute(env, days) {
    const since = Math.floor(Date.now() / 1000) - days * 86400;
    const { results } = await env.DB.prepare(
        'SELECT title, url, source, published_at AS publishedAt, sentiment, classified FROM items WHERE published_at >= ? ORDER BY published_at DESC LIMIT 4000',
    ).bind(since).all();

    const regions = REGIONS.map((r) => ({ name: r.name, lat: r.lat, lng: r.lng, total: 0, tagged: 0, pos: 0, neg: 0, neu: 0, latest: [] }));
    let matched = 0;
    for (const item of results) {
        let hit = false;
        REGIONS.forEach((r, i) => {
            if (!r.re.test(item.title)) return;
            hit = true;
            const g = regions[i];
            g.total++;
            if (item.classified && item.sentiment) {
                g.tagged++;
                if (item.sentiment === 'Positive') g.pos++; else if (item.sentiment === 'Negative') g.neg++; else g.neu++;
            }
            if (g.latest.length < 4) g.latest.push({ title: item.title, url: item.url, source: item.source, publishedAt: item.publishedAt });
        });
        if (hit) matched++;
    }
    return { days, totalArticles: results.length, matched, regions };
}
