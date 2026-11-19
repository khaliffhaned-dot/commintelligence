// Coverage for every client an organisation may see, side by side: how much, how it feels, what changed since the period before, and the
// latest negative story. One batch of queries serves up to PORTFOLIO_MAX_CLIENTS clients, so the cost does not grow with a round trip per client.
import { clientScope } from './clientaccess.js';
import { candidateStatements, shapeCandidates, findMentions, parseStored, withClientName } from './watchlist.js';

export const PORTFOLIO_MAX_CLIENTS = 50;
export const PORTFOLIO_DAYS = [7, 30];
const DAY = 86400;
const CHUNK = 30; // statements per batch

function tally(mentions) {
    const t = { Positive: 0, Neutral: 0, Negative: 0 };
    for (const m of mentions) if (t[m.sentiment] !== undefined) t[m.sentiment]++;
    const tagged = t.Positive + t.Neutral + t.Negative;
    return { mentions: mentions.length, positive: t.Positive, neutral: t.Neutral, negative: t.Negative, tagged, netSentiment: tagged ? Math.round(((t.Positive - t.Negative) / tagged) * 100) : null };
}

/**
 * Builds one row per client for the last `days` days and the `days` before them. A client whose stories hit the row cap is marked
 * `partial` (its numbers cover only the newest stories) and, if the cap cut into the earlier period, is not compared.
 * Only clients this person may see are included, and archived ones never are.
 */
export async function portfolioCoverage(env, auth, { days, now = Math.floor(Date.now() / 1000) }) {
    const orgId = auth.org.id;
    const sc = clientScope(auth, 'c.id');
    const rest = `c.archived_at IS NULL AND ${sc.clause}`; // the organisation condition is written out in each query below
    const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM clients c WHERE c.org_id = ? AND ${rest}`).bind(orgId, ...sc.args).first()).n;
    const { results: clients } = await env.DB.prepare(`SELECT c.id, c.name, c.industry, c.watchlist FROM clients c WHERE c.org_id = ? AND ${rest} ORDER BY c.name COLLATE NOCASE LIMIT ?`)
        .bind(orgId, ...sc.args, PORTFOLIO_MAX_CLIENTS).all();

    const since = now - days * DAY, prevSince = since - days * DAY;
    const lists = clients.map((c) => ({ c, wl: withClientName(parseStored(c.watchlist), c.name) }));
    const stmts = lists.flatMap(({ wl }) => candidateStatements(env.DB, wl, prevSince, orgId, null)); // [news, social] per client, both periods in one read
    const results = [];
    for (let i = 0; i < stmts.length; i += CHUNK) results.push(...(await env.DB.batch(stmts.slice(i, i + CHUNK))));

    const rows = lists.map(({ c, wl }, i) => {
        const all = shapeCandidates(results[2 * i].results, results[2 * i + 1].results);
        const partial = all.truncated && all.coveredFrom > since; // the newest stories do not even fill this period
        const comparable = !(all.truncated && all.coveredFrom > prevSince);
        const cur = findMentions(all.filter((r) => r.publishedAt >= since), wl).mentions; // newest first
        const prev = comparable && !partial ? tally(findMentions(all.filter((r) => r.publishedAt < since), wl).mentions) : null;
        const series = Array.from({ length: days }, () => 0);
        for (const m of cur) { const d = Math.min(days - 1, Math.max(0, Math.floor((m.publishedAt - since) / DAY))); series[d]++; }
        const neg = cur.find((m) => m.sentiment === 'Negative');
        return {
            id: c.id, name: c.name, industry: c.industry || '', hasWatchlist: !!parseStored(c.watchlist),
            ...tally(cur), previous: prev ? { mentions: prev.mentions, negative: prev.negative, tagged: prev.tagged, netSentiment: prev.netSentiment } : null,
            series, partial,
            latestNegative: neg ? { title: String(neg.title).slice(0, 200), url: /^https?:\/\//i.test(neg.url || '') ? neg.url : null, source: neg.source, publishedAt: neg.publishedAt } : null,
        };
    });
    return { days, clients: rows, total, capped: total > clients.length, from: new Date(since * 1000).toISOString().slice(0, 10), generatedAt: now };
}
