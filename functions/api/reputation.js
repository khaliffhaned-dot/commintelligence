import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { fetchCandidates, findMentions, parseStored } from '../_lib/watchlist.js';

const PER_ORG_PER_HOUR = 120;
const MAX_ITEMS = 3000; // sent to the browser, which groups them

// GET /api/reputation?clientId=...&years=3  -> every stored mention of this client over the period, newest first.
// The browser groups them (by month, sentiment, source or sector). Tags are the AI's unless this organisation corrected them.
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    const clientId = u.searchParams.get('clientId');
    if (!clientId) return json({ error: 'Missing clientId.' }, 400);
    const client = await env.DB.prepare('SELECT id, name, watchlist FROM clients WHERE id = ? AND org_id = ?').bind(clientId, orgId).first();
    if (!client) return json({ error: 'Not found.' }, 404);
    const watchlist = parseStored(client.watchlist);
    if (!watchlist) return json({ client: { id: client.id, name: client.name }, watchlist: null, items: [] }, 200, { 'Cache-Control': 'no-store' });
    if (!(await allowAttempt(env, `rep:${orgId}`, PER_ORG_PER_HOUR, 3600))) return json({ error: 'Too many requests. Try again shortly.' }, 429);

    const years = Math.min(Math.max(parseInt(u.searchParams.get('years') || '3', 10) || 3, 1), 5);
    const now = Math.floor(Date.now() / 1000);
    const rows = await fetchCandidates(env.DB, watchlist, now - years * 365 * 86400, orgId);
    const { mentions } = findMentions(rows, watchlist);
    const items = mentions.slice(0, MAX_ITEMS).map((m) => ({
        kind: m.kind, id: m.id, title: m.title.slice(0, 300), url: m.url, source: m.source, publishedAt: m.publishedAt,
        sentiment: m.sentiment || null, sector: m.sector || null, reviewed: !!m.reviewed, risk: m.risk || null, riskConf: m.riskConf ?? null,
    }));
    const oldest = items.length ? items[items.length - 1].publishedAt : null;
    return json({
        client: { id: client.id, name: client.name }, minConf: data.auth.org.riskMinConf ?? 60, years, total: mentions.length, truncated: mentions.length > MAX_ITEMS,
        oldest, newest: items.length ? items[0].publishedAt : null, items, generatedAt: now,
    }, 200, { 'Cache-Control': 'no-store' });
}
