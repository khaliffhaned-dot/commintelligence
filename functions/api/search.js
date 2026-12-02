import { json } from '../_lib/intel.js';
import { matchSql, parseQuery } from '../_lib/query.js';

// GET /api/search?q=name -> real stored coverage that mentions the name (news headlines, plus social posts if collected).
// This only searches what the platform has stored. It invents nothing.
export async function onRequestGet({ request, env }) {
    const q = String(new URL(request.url).searchParams.get('q') || '').trim().slice(0, 120);
    // The same plain syntax in every language: a b (both), a OR b, "exact phrase", -word (not). See _lib/query.js.
    const parsed = parseQuery(q);
    if (q.length < 1 || !parsed.groups.length) return json({ error: 'Enter at least 2 characters (1 for Chinese).' }, 400);
    // INSTR rather than LIKE: D1 refuses LIKE patterns over 50 bytes, which would break searches for long names.
    const t = matchSql('title', parsed), x = matchSql('text', parsed);

    const [news, social, span] = await Promise.all([
        env.DB.prepare(`SELECT title, url, source, published_at AS publishedAt, sentiment, sector FROM items
                        WHERE ${t.clause} ORDER BY published_at DESC LIMIT 60`).bind(...t.args).all().then((r) => r.results),
        env.DB.prepare(`SELECT text, url, channel, label, published_at AS publishedAt, sentiment FROM social_posts
                        WHERE ${x.clause} ORDER BY published_at DESC LIMIT 20`).bind(...x.args).all().then((r) => r.results),
        env.DB.prepare('SELECT COUNT(*) AS total, MIN(published_at) AS oldest FROM items').first(),
    ]);

    const tally = { Positive: 0, Neutral: 0, Negative: 0, Untagged: 0 };
    for (const n of news) tally[n.sentiment && tally[n.sentiment] !== undefined ? n.sentiment : 'Untagged']++;
    return json({ q, news, social, tally, corpus: { articles: span.total, oldest: span.oldest } }, 200, { 'Cache-Control': 'no-store' });
}
