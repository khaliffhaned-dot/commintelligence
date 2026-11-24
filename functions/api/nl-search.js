import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { loadClient } from '../_lib/clientaccess.js';
import { containsAny } from '../_lib/sqltext.js';
import { parseStored, withClientName } from '../_lib/watchlist.js';
import { describe, parseQuery, titleLanguage } from '../_lib/nlsearch.js';
import { track } from '../_lib/metrics.js';

const MAX_ROWS = 600, MAX_RESULTS = 40;

// POST /api/nl-search { query, clientId? }
// Ask for coverage in plain words. The request is turned into fixed filters (topic words, sentiment, sector, language, period), the filters
// are shown back in the answer, and stored coverage is searched with them. The AI never writes a query. Language is judged from the
// headline's own letters and words, so it is a good guess, not a label from the source. Sentiment is the stored AI estimate.
export async function onRequestPost({ request, env, data }) {
    try {
        const auth = data.auth, orgId = auth.org.id;
        let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
        const query = String((b && b.query) || '').replace(/\s+/g, ' ').trim();
        if (query.length < 3) return json({ error: 'Describe what you want to find, for example: negative coverage of our bank in Chinese media this month.' }, 400);
        if (query.length > 300) return json({ error: 'Keep the request under 300 characters.' }, 400);
        if (!(await allowAttempt(env, `nlsearch:${orgId}`, 30, 3600))) return json({ error: 'Too many searches. Try again shortly.' }, 429);
        const quota = await consume(env, auth, 'ai_request');
        if (!quota.ok) return limitResponse(quota, 'ai_request');

        const { filters, by } = await parseQuery(env, query, orgId);
        let ownName = '', ownTerms = [];
        if (b.clientId) {
            const client = await loadClient(env, auth, String(b.clientId), { columns: 'id, name, watchlist' });
            if (!client) return json({ error: 'Not found.' }, 404);
            ownName = client.name;
            ownTerms = withClientName(parseStored(client.watchlist), client.name).include;
        }

        const where = ['published_at >= ?'], args = [Math.floor(Date.now() / 1000) - filters.days * 86400];
        if (filters.sentiment) { where.push('sentiment = ?'); args.push(filters.sentiment); }
        if (filters.sector) { where.push('sector = ?'); args.push(filters.sector); }
        if (filters.terms.length) { const c = containsAny('title', filters.terms); where.push(c.clause); args.push(...c.args); }
        if (filters.ownBrand && ownTerms.length) { const c = containsAny('title', ownTerms); where.push(c.clause); args.push(...c.args); }
        const { results } = await env.DB.prepare(
            `SELECT id, title, url, source, published_at AS publishedAt, sector, sentiment FROM items WHERE ${where.join(' AND ')} ORDER BY published_at DESC LIMIT ?`,
        ).bind(...args, MAX_ROWS).all();

        track(env, 'nl_search', [by], [results.length], orgId);
        const rows = results.map((r) => ({ ...r, language: titleLanguage(r.title) })).filter((r) => !filters.language || r.language === filters.language);
        return json({
            query, understood: describe(filters, ownName), filters, readBy: by, total: rows.length, truncated: results.length >= MAX_ROWS,
            results: rows.slice(0, MAX_RESULTS),
            note: 'Searched in stored headlines. Sentiment is an AI estimate, and language is judged from the headline text.',
        }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('nl-search failed', (e && e.stack) || e);
        return json({ error: 'The search could not be run. Please try again.' }, 500);
    }
}
