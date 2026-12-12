import { json } from '../_lib/intel.js';
import { loadClient } from '../_lib/clientaccess.js';
import { allowAttempt } from '../_lib/auth.js';
import { fetchCandidates } from '../_lib/watchlist.js';
import { competitorBoard, DAY, parseStored, withClientName } from '../_lib/marketing.js';

// GET /api/competitors?clientId=...&days=30 -> the client against the rivals on its saved watchlist (up to 5), from stored coverage.
export async function onRequestGet({ request, env, data }) {
    const u = new URL(request.url), orgId = data.auth.org.id;
    const clientId = u.searchParams.get('clientId');
    if (!clientId) return json({ error: 'Missing clientId.' }, 400);
    const client = await loadClient(env, data.auth, clientId, { columns: 'id, name, industry, watchlist' });
    if (!client) return json({ error: 'Not found.' }, 404);
    const days = Math.min(Math.max(parseInt(u.searchParams.get('days') || '30', 10) || 30, 1), 365);
    if (!(await allowAttempt(env, `mkt:${orgId}`, 200, 3600))) return json({ error: 'Too many requests. Try again shortly.' }, 429);
    const saved = parseStored(client.watchlist);
    const wl = withClientName(saved, client.name);
    const now = Math.floor(Date.now() / 1000);
    const rows = await fetchCandidates(env.DB, wl, now - days * DAY, orgId, null);
    const board = competitorBoard(rows, wl);
    return json({ client: { id: client.id, name: client.name }, days, ...board, hasRivals: board.rivals.length > 0 }, 200, { 'Cache-Control': 'no-store' });
}
