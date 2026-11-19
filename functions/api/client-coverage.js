import { json } from '../_lib/intel.js';
import { loadClient } from '../_lib/clientaccess.js';
import { allowAttempt } from '../_lib/auth.js';
import { ALL_TIME_DAYS, analyze, fetchCandidates, normalizeWatchlist, parseStored, withClientName } from '../_lib/watchlist.js';

const MAX_DAYS = ALL_TIME_DAYS; // up to "all time"
const PER_ORG_PER_HOUR = 200; // each request scans stored coverage, so keep it bounded

const windowDays = (v) => Math.min(Math.max(parseInt(v || '30', 10) || 30, 1), MAX_DAYS);

// GET  /api/client-coverage?clientId=...&days=30   -> mentions of this client's watchlist in stored coverage
// POST /api/client-coverage { watchlist, days }     -> the same for an unsaved watchlist, so it can be tried before saving
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    const clientId = u.searchParams.get('clientId');
    if (!clientId) return json({ error: 'Missing clientId.' }, 400);
    const client = await loadClient(env, data.auth, clientId, { columns: 'id, name, industry, watchlist' });
    if (!client) return json({ error: 'Not found.' }, 404);

    const watchlist = parseStored(client.watchlist);
    const days = windowDays(u.searchParams.get('days'));
    const base = { client: { id: client.id, name: client.name }, days, watchlist };
    if (!(await allowAttempt(env, `cov:${orgId}`, PER_ORG_PER_HOUR, 3600))) return json({ error: 'Too many requests. Try again shortly.' }, 429);

    const now = Math.floor(Date.now() / 1000);
    const effective = withClientName(watchlist, client.name); // the saved watchlist (if any) plus the client's own name
    const rows = await fetchCandidates(env.DB, effective, now - days * 86400, orgId);
    return json({ ...base, coverage: analyze(rows, effective, { days, now }), generatedAt: now }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const wl = normalizeWatchlist(b.watchlist === undefined ? {} : b.watchlist);
    if (wl.error || !wl.value) return json({ error: wl.error || 'Add at least one brand name or alias to look for.' }, 400);
    const orgId = data.auth.org.id;
    if (!(await allowAttempt(env, `cov:${orgId}`, PER_ORG_PER_HOUR, 3600))) return json({ error: 'Too many requests. Try again shortly.' }, 429);

    const days = windowDays(b.days);
    const now = Math.floor(Date.now() / 1000);
    const rows = await fetchCandidates(env.DB, wl.value, now - days * 86400, orgId);
    return json({ days, watchlist: wl.value, coverage: analyze(rows, wl.value, { days, now, latest: 12 }), generatedAt: now }, 200, { 'Cache-Control': 'no-store' });
}
