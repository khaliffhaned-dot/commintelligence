import { json, sha256 } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { classify } from '../_lib/classify.js';
import { containsAny } from '../_lib/sqltext.js';
import { compile, parseStored } from '../_lib/watchlist.js';
import { buildQuery, fetchGdelt, quarterWindows, MIN_GAP_SECONDS, RATE_LIMIT_BACKOFF_SECONDS, HISTORY_YEARS } from '../_lib/gdelt.js';

const STEPS_PER_HOUR = 80;   // per organisation: a full three-year run is 13 windows plus tagging
const TAG_BATCH = 12, TAG_BATCHES_PER_STEP = 3;

const stateKey = (clientId) => `backfill:${clientId}`;
async function loadState(db, clientId) {
    const row = await db.prepare('SELECT value FROM meta WHERE key = ?').bind(stateKey(clientId)).first();
    try { return row ? JSON.parse(row.value) : { windows: {} }; } catch { return { windows: {} }; }
}
const saveState = (db, clientId, st) => db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(stateKey(clientId), JSON.stringify(st)).run();

async function loadClient(env, orgId, clientId) {
    if (!clientId) return { error: json({ error: 'Missing clientId.' }, 400) };
    const client = await env.DB.prepare('SELECT id, name, watchlist FROM clients WHERE id = ? AND org_id = ?').bind(clientId, orgId).first();
    if (!client) return { error: json({ error: 'Not found.' }, 404) };
    const watchlist = parseStored(client.watchlist);
    if (!watchlist) return { error: json({ error: 'Set up this client\'s brand names first (Clients, then Watchlist).' }, 400) };
    return { client, watchlist };
}

const untaggedFor = (watchlist) => {
    const t = containsAny('title', watchlist.include);
    return { clause: `(classified = 0 OR audience IS NULL) AND ${t.clause}`, args: t.args };
};

// GET  /api/backfill?clientId=...   -> the plan (one window per quarter for three years) and which windows are done
// POST /api/backfill { clientId, action: 'fetch', window: n }  (owner only) -> fetches one window from the history source and stores matching headlines
// POST /api/backfill { clientId, action: 'tag' }               -> tags a few of this client's untagged headlines with AI
export async function onRequestGet({ request, env, data }) {
    const { error, client, watchlist } = await loadClient(env, data.auth.org.id, new URL(request.url).searchParams.get('clientId'));
    if (error) return error;
    const st = await loadState(env.DB, client.id);
    const windows = quarterWindows(new Date()).map((w) => ({ index: w.index, label: w.label, done: !!st.windows[w.index], ...(st.windows[w.index] || {}) }));
    const u = untaggedFor(watchlist);
    const left = await env.DB.prepare(`SELECT COUNT(*) AS n FROM items WHERE ${u.clause}`).bind(...u.args).first();
    return json({ client: { id: client.id, name: client.name }, years: HISTORY_YEARS, windows, untagged: left.n, query: buildQuery(watchlist.include) }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    // Shared resources are spent here (the AI quota, the history source's rate limit, the shared news table), so, like /api/pull, only an owner may run it.
    const denied = requireOwner(data);
    if (denied) return denied;
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const { error, client, watchlist } = await loadClient(env, orgId, b.clientId);
    if (error) return error;
    if (!(await allowAttempt(env, `backfill:${orgId}`, STEPS_PER_HOUR, 3600))) return json({ error: 'Too many history requests this hour. Try again later.' }, 429);

    if (b.action === 'tag') {
        if (!env.AI) return json({ error: 'AI tagging is not available.' }, 500);
        const u = untaggedFor(watchlist);
        const { results } = await env.DB.prepare(`SELECT id, title FROM items WHERE ${u.clause} ORDER BY published_at DESC LIMIT ?`).bind(...u.args, TAG_BATCH * TAG_BATCHES_PER_STEP).all();
        const update = env.DB.prepare('UPDATE items SET sector = ?, sentiment = ?, audience = ?, risk = ?, risk_conf = ?, classified = 1 WHERE id = ?');
        let tagged = 0, failures = 0;
        for (let i = 0; i < results.length; i += TAG_BATCH) {
            const batch = results.slice(i, i + TAG_BATCH);
            try {
                const tags = await classify(env, batch.map((x) => ({ text: x.title })));
                await env.DB.batch(batch.map((it, j) => update.bind(tags[j].sector, tags[j].sentiment, tags[j].audience, tags[j].risk, tags[j].riskConf, it.id)));
                tagged += batch.length;
            } catch (e) { failures++; console.error('backfill classify failed', e && e.message); }
        }
        const left = await env.DB.prepare(`SELECT COUNT(*) AS n FROM items WHERE ${u.clause}`).bind(...u.args).first();
        return json({ ok: true, tagged, failures, untagged: left.n });
    }

    if (b.action !== 'fetch') return json({ error: 'Unknown action.' }, 400);
    const windows = quarterWindows(new Date());
    const w = windows[Number(b.window)];
    if (!w || !Number.isInteger(Number(b.window))) return json({ error: 'Unknown window.' }, 400);
    const query = buildQuery(watchlist.include);
    if (!query) return json({ error: 'The brand names are too short to search history (3 characters or more).' }, 400);

    // The history source allows one request every 5 seconds, shared by everyone using this server.
    const now = Math.floor(Date.now() / 1000);
    const last = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_gdelt'").first();
    if (last && now - Number(last.value) < MIN_GAP_SECONDS) return json({ ok: false, retry: true, retryAfter: MIN_GAP_SECONDS - (now - Number(last.value)) });
    await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('last_gdelt', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(now)).run();

    const got = await fetchGdelt(query, w);
    if (got.error) return json({ ok: false, retry: !!got.retry, retryAfter: got.retry ? RATE_LIMIT_BACKOFF_SECONDS : undefined, error: got.error });

    // Keep only headlines that name the brand (and none of the exclusions), the app's rule everywhere.
    const re = compile(watchlist);
    const keep = got.articles.filter((a) => re.include && re.include.test(a.title) && !(re.exclude && re.exclude.test(a.title)));
    let added = 0;
    if (keep.length) {
        const stmt = env.DB.prepare("INSERT OR IGNORE INTO items (id, title, url, source, published_at, fetched_at, query, classified) VALUES (?, ?, ?, ?, ?, ?, 'history', 0)");
        const rows = await Promise.all(keep.map(async (a) => ({ ...a, id: await sha256(a.url) })));
        for (let i = 0; i < rows.length; i += 50) {
            const res = await env.DB.batch(rows.slice(i, i + 50).map((a) => stmt.bind(a.id, a.title, a.url, a.source, a.publishedAt, now)));
            added += res.reduce((s, r) => s + ((r.meta && r.meta.changes) || 0), 0);
        }
    }
    const st = await loadState(env.DB, client.id);
    st.windows[w.index] = { at: now, found: got.rawCount, matched: keep.length, added, capped: got.capped };
    await saveState(env.DB, client.id, st);
    await auditAs(env, data, request, 'history.load', client.name, `${w.label}: ${added} added`);
    return json({ ok: true, window: w.index, label: w.label, found: got.rawCount, matched: keep.length, added, capped: got.capped });
}
