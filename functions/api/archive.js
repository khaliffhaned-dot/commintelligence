import { json, sha256 } from '../_lib/intel.js';
import { canAccessClientId, loadClient } from '../_lib/clientaccess.js';
import { allowAttempt } from '../_lib/auth.js';
import { parseStored, withClientName } from '../_lib/watchlist.js';
import { readerConfigured } from '../_lib/archive.js';
import { buildQueries, parsePeriod, runSql, shapeResult, tableName, termGroups } from '../_lib/archive-sql.js';
import { track } from '../_lib/metrics.js';

// GET /api/archive?clientId=...&granularity=year|month[&from=2022&to=2026 | &from=2025-01&to=2026-06]
// The all-time trend for one client, read from the coverage archive (Basin SQL over the Iceberg table written by functions/_lib/archive.js):
// mentions, sentiment mix and share of voice per year or month, and the client's top outlets over the whole period.
// The archive holds shared coverage only; this organisation's scope comes from the client it may see (loadClient) and that client's watchlist.
// With the archive switched off (COVERAGE_ARCHIVE is not "on", or the SQL settings are missing) it answers { enabled: false } and does nothing.
// Answers are cached in KV (CACHE) for an hour per organisation, client, watchlist and period.
export const CACHE_SECONDS = 3600;
const PER_ORG_PER_HOUR = 120; // uncached answers each run two Basin SQL queries, which are billed by data scanned

export async function onRequestGet({ request, env, data }) {
    const auth = data.auth;
    const u = new URL(request.url);
    const clientId = u.searchParams.get('clientId');
    if (!clientId) return json({ error: 'Missing clientId.' }, 400);
    // Another organisation's client, an archived one or a restricted one this person may not see: all "not found".
    if (!(await canAccessClientId(env, auth, clientId))) return json({ error: 'Not found.' }, 404);
    const client = await loadClient(env, auth, clientId, { columns: 'id, name, watchlist' });
    if (!client) return json({ error: 'Not found.' }, 404);

    if (!readerConfigured(env)) return json({ enabled: false, note: 'Archive not connected yet.' }, 200, { 'Cache-Control': 'no-store' });
    const table = tableName(env);
    if (!table) return json({ enabled: false, note: 'The archive table name is not set correctly.' }, 200, { 'Cache-Control': 'no-store' });

    const p = parsePeriod(u.searchParams);
    if (p.error) return json({ error: p.error }, 400);
    const groups = termGroups(withClientName(parseStored(client.watchlist), client.name));
    if (groups.error) return json({ error: groups.error }, 400);

    const orgId = auth.org.id;
    const key = `archive:${orgId}:${client.id}:${p.granularity}:${p.from}:${p.to}:${(await sha256(JSON.stringify(groups))).slice(0, 32)}`;
    if (env.CACHE) {
        try {
            const hit = await env.CACHE.get(key, 'json');
            if (hit) return json({ ...hit, cached: true }, 200, { 'Cache-Control': 'no-store' });
        } catch (e) { console.error('archive cache read failed', e && e.message); }
    }
    if (!(await allowAttempt(env, `archive:${orgId}`, PER_ORG_PER_HOUR, 3600))) return json({ error: 'Too many requests. Try again shortly.' }, 429);

    const q = buildQueries(table, p, groups);
    let seriesRows, outletRows;
    try {
        [seriesRows, outletRows] = await Promise.all([runSql(env, q.series), runSql(env, q.outlets)]);
    } catch (e) {
        console.error('archive query failed', e && e.message);
        return json({ error: 'The archive could not be read just now. Try again later.' }, 502);
    }
    const out = { enabled: true, ...shapeResult(p, groups, seriesRows, outletRows, client.name), generatedAt: Math.floor(Date.now() / 1000) };
    if (env.CACHE) {
        try { await env.CACHE.put(key, JSON.stringify(out), { expirationTtl: CACHE_SECONDS }); }
        catch (e) { console.error('archive cache write failed', e && e.message); }
    }
    track(env, 'archive_view', [p.granularity], [out.totals.mentions], orgId);
    return json({ ...out, cached: false }, 200, { 'Cache-Control': 'no-store' });
}
