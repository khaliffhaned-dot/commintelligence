import { json } from '../_lib/intel.js';
import { sharedCache } from '../_lib/cache.js';
import { extractTopics } from '../_lib/topics.js';

// GET /api/topics?hours=24 -> { hours, articles, topics: [{ term, n, net }] }
// The words and phrases that recur in the stored headlines of the last day (6 to 72 hours), counted, not written by a model. The stored news is shared by every
// organisation, so nothing here is specific to one: it is cached for ten minutes like the other shared dashboard numbers.
export async function onRequestGet({ request, env }) {
    const hours = Math.min(Math.max(parseInt(new URL(request.url).searchParams.get('hours') || '24', 10) || 24, 6), 72);
    return json(await sharedCache(env, 'topics:' + hours, () => compute(env, hours), 600), 200, { 'Cache-Control': 'no-store' });
}

async function compute(env, hours) {
    const since = Math.floor(Date.now() / 1000) - hours * 3600;
    const { results } = await env.DB.prepare('SELECT title, sentiment, classified FROM items WHERE published_at >= ? ORDER BY published_at DESC LIMIT 3000').bind(since).all();
    return { hours, articles: results.length, topics: extractTopics(results) };
}
