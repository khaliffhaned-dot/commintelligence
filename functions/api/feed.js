import { SECTORS, SENTIMENTS, AUDIENCES, json } from '../_lib/intel.js';
import { RISKS } from '../_lib/risk.js';
import { REGIONS, regionByName } from '../_lib/states.js';
import { clusterHeadlines } from '../_lib/cluster.js';
import { isRoutineAlert } from '../_lib/routine.js';
import { loadClient } from '../_lib/clientaccess.js';
import { containsAny } from '../_lib/sqltext.js';
import { termsFor } from '../_lib/spike.js';

// GET /api/feed?sector=&sentiment=&audience=&limit=50&raw=1&routine=hide&clientId=
// routine=hide leaves out routine weather and traffic bulletins (flagged, never deleted); the answer says how many were left out.
// clientId= keeps only headlines that name that client or its watchlist terms.
// By default the same story run by several outlets is grouped into one item (with `duplicates` and `alsoIn`), so the feed shows
// signal, not the same wire copy five times. `raw=1` turns grouping off.
export async function onRequestGet({ request, env, data }) {
    const minConf = (data && data.auth && data.auth.org.riskMinConf) ?? 60;
    if (!env.DB) return json({ error: 'Missing D1 (DB) binding.' }, 500);
    const u = new URL(request.url);
    const where = [];
    const args = [];
    const sector = u.searchParams.get('sector');
    const sentiment = u.searchParams.get('sentiment');
    if (sector && SECTORS.includes(sector)) { where.push('sector = ?'); args.push(sector); }
    if (sentiment && SENTIMENTS.includes(sentiment)) { where.push('sentiment = ?'); args.push(sentiment); }
    const audience = u.searchParams.get('audience');
    if (audience && AUDIENCES.includes(audience)) { where.push('audience = ?'); args.push(audience); }
    // risk=flagged (any flag) or one label; only flags at or above the organisation's threshold count
    const risk = u.searchParams.get('risk');
    if (risk === 'flagged' || (risk && risk !== 'none' && RISKS.includes(risk))) {
        where.push(risk === 'flagged' ? "risk IS NOT NULL AND risk != 'none' AND risk_conf >= ?" : 'risk = ? AND risk_conf >= ?');
        if (risk !== 'flagged') args.push(risk);
        args.push(minConf);
    }
    const limit = Math.min(Math.max(parseInt(u.searchParams.get('limit') || '50', 10) || 50, 1), 200);
    const clientId = u.searchParams.get('clientId');
    if (clientId) {
        const client = data && data.auth ? await loadClient(env, data.auth, clientId, { columns: 'id, name, watchlist' }) : null;
        if (!client) return json({ error: 'Choose one of your clients.' }, 404);
        const terms = termsFor(client);
        if (!terms.length) return json({ items: [], minConf, lastPull: null, total: 0, hiddenRoutine: 0, hiddenDuplicates: 0, scope: 'client' }, 200, { 'Cache-Control': 'no-store' });
        const t = containsAny('title', terms); where.push(t.clause); args.push(...t.args);
    }
    const hideRoutine = u.searchParams.get('routine') === 'hide';
    // state=<name>: headlines that name the state. SQL finds candidates (LIKE is case-insensitive), the whole-word rule then decides.
    const region = regionByName(u.searchParams.get('state'));
    if (region) { where.push('(' + region.like.map(() => 'title LIKE ?').join(' OR ') + ')'); args.push(...region.like); }

    const cluster = u.searchParams.get('raw') !== '1';
    // When grouping, pull a wider slice first so duplicates can be found, then keep `limit` grouped stories.
    const fetchN = region ? 1000 : (cluster || hideRoutine ? Math.min(800, limit * 5) : limit);
    const { results } = await env.DB.prepare(
        `SELECT id, title, url, source, published_at AS publishedAt, sector, sentiment, audience, classified, risk, risk_conf AS riskConf, image_url AS imageUrl
         FROM items ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY published_at DESC LIMIT ?`,
    ).bind(...args, fetchN).all();
    let items = (region ? results.filter((r) => region.re.test(r.title)) : results).map((r) => ({ ...r, routine: isRoutineAlert(r.title), state: (REGIONS.find((g) => g.re.test(r.title)) || {}).name || null }));
    let hiddenRoutine = 0, hiddenDuplicates = 0;
    if (hideRoutine) { const before = items.length; items = items.filter((r) => !r.routine); hiddenRoutine = before - items.length; }
    if (cluster) { const before = items.length; items = clusterHeadlines(items); hiddenDuplicates = before - items.length; }
    items = items.slice(0, limit);
    const last = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_pull'").first();
    const total = await env.DB.prepare('SELECT COUNT(*) AS n FROM items').first();
    return json({ items, minConf, lastPull: last ? Number(last.value) : null, total: total.n, hiddenRoutine, hiddenDuplicates, scope: clientId ? 'client' : 'broad' }, 200, { 'Cache-Control': 'no-store' });
}
