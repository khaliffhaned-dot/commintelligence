import { json } from '../_lib/intel.js';
import { clientScope } from '../_lib/clientaccess.js';
import { compile, parseStored, withClientName } from '../_lib/watchlist.js';
import { CAT_LABELS, R3_NOTE, detect3R } from '../_lib/r3.js';

// GET /api/r3?days=7&scope=issues|all&cat=race|religion|royalty[&summary=1]
// Stories in the stored news that are about race, religion or royalty, with how heated the wording is and which of your clients they name.
// News is shared; the client names come from this organisation's own clients. summary=1 returns the counts only (the header badge uses it).
const MAX_ROWS = 5000;

export async function onRequestGet({ request, env, data }) {
    const q = new URL(request.url).searchParams, auth = data.auth;
    const days = Math.min(Math.max(parseInt(q.get('days') || '7', 10) || 7, 1), 30);
    const since = Math.floor(Date.now() / 1000) - days * 86400;
    const { results: rows } = await env.DB.prepare('SELECT id, title, url, source, published_at AS publishedAt, sentiment FROM items WHERE published_at >= ? ORDER BY published_at DESC LIMIT ?').bind(since, MAX_ROWS).all();

    const day = Math.floor(Date.now() / 1000) - 86400;
    const summary = { days, issues: 0, mentions: 0, issuesLast24h: 0, byCat: { race: 0, religion: 0, royalty: 0 } };
    const found = [];
    for (const r of rows) {
        const d = detect3R(r.title);
        if (!d) continue;
        if (d.heated) { summary.issues++; if (r.publishedAt >= day) summary.issuesLast24h++; } else summary.mentions++;
        for (const c of d.cats) summary.byCat[c]++;
        found.push({ ...r, ...d });
    }
    if (q.get('summary')) return json({ summary, note: R3_NOTE }, 200, { 'Cache-Control': 'no-store' });

    // which of this organisation's clients a story names
    const sc = clientScope(auth, 'c.id');
    const { results: clients } = await env.DB.prepare(`SELECT c.id, c.name, c.watchlist FROM clients c WHERE c.org_id = ? AND c.archived_at IS NULL AND ${sc.clause} LIMIT 200`).bind(auth.org.id, ...sc.args).all();
    const watch = clients.map((c) => ({ id: c.id, name: c.name, re: compile(withClientName(parseStored(c.watchlist), c.name)) }));
    const names = (title) => watch.filter((c) => c.re.include && c.re.include.test(title) && !(c.re.exclude && c.re.exclude.test(title))).map((c) => c.name);

    // "scope" is the parameter name: Cloudflare's edge treats any "?level=" on this domain as an image request and answers 401 before the app runs ("level" is still read for old callers).
    const level = (q.get('scope') || q.get('level')) === 'all' ? 'all' : 'issues', cat = CAT_LABELS[q.get('cat')] ? q.get('cat') : null;
    const stories = found.filter((s) => (level === 'all' || s.heated) && (!cat || s.cats.includes(cat)))
        .slice(0, 150).map((s) => ({ id: s.id, title: s.title, url: s.url, source: s.source, publishedAt: s.publishedAt, sentiment: s.sentiment, cats: s.cats, heated: s.heated, hits: s.hits, clients: names(s.title) }));
    // stories that name one of your clients come first, then the newest
    stories.sort((a, b) => (b.clients.length ? 1 : 0) - (a.clients.length ? 1 : 0) || b.publishedAt - a.publishedAt);
    return json({ summary, stories, labels: CAT_LABELS, note: R3_NOTE }, 200, { 'Cache-Control': 'no-store' });
}
