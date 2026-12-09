import { fetchCandidates, findMentions, parseStored, withClientName } from './watchlist.js';

// Auto-clipping: every new story that matches a client's watchlist is kept in Clippings for that client, with no one saving it by hand.
// Runs hourly from the cron Worker. It looks back WINDOW_HOURS each time, so a missed run catches up, and a story already clipped (same
// client, same link) is never clipped twice. People can edit or delete an auto clip like any other. The sentiment is the AI's tag and
// is stored as the AI's (no person set it), the same way the rest of the app labels it.
export const WINDOW_HOURS = 26;
export const MAX_CLIENTS = 300;
export const MAX_PER_CLIENT = 50;
const SOURCE_LABEL = 'Auto-clip';

const kindOf = (r) => (r.kind === 'social' ? 'social' : 'web');
const SENT = new Set(['Positive', 'Neutral', 'Negative']);

/** Clips new mentions for every active client with a watchlist. Returns { clients, clipped }. */
export async function runAutoClip(env, now = Math.floor(Date.now() / 1000)) {
    if (!env.DB) return { clients: 0, clipped: 0 };
    const since = now - WINDOW_HOURS * 3600;
    const { results: clients } = await env.DB.prepare(
        'SELECT id, org_id, name, watchlist FROM clients WHERE archived_at IS NULL ORDER BY org_id, id LIMIT ?'
    ).bind(MAX_CLIENTS).all();
    let clipped = 0, scanned = 0;
    for (const c of clients) {
        const wl = withClientName(parseStored(c.watchlist), c.name); // the same terms the Coverage screen uses: saved brand terms plus the client's name
        if (!wl.include.length) continue;
        scanned++;
        try {
            const rows = await fetchCandidates(env.DB, wl, since, c.org_id);
            const { mentions } = findMentions(rows, wl);
            const fresh = mentions.filter((m) => m.url).slice(0, MAX_PER_CLIENT);
            if (!fresh.length) continue;
            const marks = fresh.map(() => '?').join(',');
            const { results: have } = await env.DB.prepare(`SELECT url FROM clippings WHERE org_id = ? AND client_id = ? AND url IN (${marks})`).bind(c.org_id, c.id, ...fresh.map((m) => m.url)).all();
            const seen = new Set(have.map((h) => h.url));
            const todo = fresh.filter((m) => !seen.has(m.url));
            if (!todo.length) continue;
            await env.DB.batch(todo.map((m) => env.DB.prepare(
                `INSERT INTO clippings (id, org_id, client_id, kind, title, outlet, aired_at, language, url, sentiment, sentiment_set_by, notes, created_by, created_by_name, created_at, updated_at)
                 VALUES (?,?,?,?,?,?,?,?,?,?,NULL,?,?,?,?,?)`
            ).bind(crypto.randomUUID(), c.org_id, c.id, kindOf(m), String(m.title).slice(0, 200), m.source ? String(m.source).slice(0, 150) : null,
                new Date(m.publishedAt * 1000).toISOString().slice(0, 19), 'unknown', m.url, SENT.has(m.sentiment) ? m.sentiment : null,
                m.matchedTerm ? `Matched “${String(m.matchedTerm).slice(0, 60)}”. Saved automatically.` : 'Saved automatically.', 'auto', SOURCE_LABEL, now, now)));
            clipped += todo.length;
        } catch (e) {
            console.error('auto-clip failed for a client', e && e.message); // one client's failure never stops the others
        }
    }
    return { clients: scanned, clipped };
}
