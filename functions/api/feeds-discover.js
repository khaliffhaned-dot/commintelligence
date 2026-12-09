import { json } from '../_lib/intel.js';
import { requireSiteAdmin } from '../_lib/roles.js';
import { allowAttempt } from '../_lib/auth.js';
import { auditAs } from '../_lib/audit.js';
import { suggestSites, findFeed } from '../_lib/discover.js';

// POST /api/feeds-discover { focus? } -> { candidates: [{ name, kind, siteUrl, feedUrl, items }], skipped: [{ name, reason }] }
// Platform administrator only, like the feeds it feeds. An AI model suggests sites; the server checks each one has a real, readable feed.
// Nothing is added here: the administrator adds the feeds they want through POST /api/feeds.
export async function onRequestPost({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    if (!env.AI || !env.DB) return json({ error: 'The AI is not available.' }, 503);
    let b = {}; try { b = await request.json(); } catch { /* focus is optional */ }
    const focus = String((b && b.focus) || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!(await allowAttempt(env, 'discover:' + data.auth.org.id, 6, 3600))) return json({ error: 'Source search limit reached. Try again later.' }, 429);
    const { results } = await env.DB.prepare('SELECT url FROM feeds').all();
    const have = new Set();
    for (const r of results || []) { try { have.add(new URL(r.url).hostname.toLowerCase().replace(/^www\./, '')); } catch { /* skip */ } }
    let sites;
    try { sites = await suggestSites(env, focus, [...have], data.auth.org.id); }
    catch (e) { console.error('source suggestion failed', (e && e.message) || e); return json({ error: 'The AI could not suggest sources right now. Try again shortly.' }, 502); }
    const checked = await Promise.all(sites.map(async (s) => ({ s, f: await findFeed(env, s.url) })));
    const candidates = [], skipped = [];
    for (const { s, f } of checked) {
        if (f.feedUrl) candidates.push({ name: f.title && f.title.length > 2 ? f.title : s.name, kind: s.kind, siteUrl: s.url, feedUrl: f.feedUrl, items: f.items });
        else skipped.push({ name: s.name, reason: f.reason });
    }
    await auditAs(env, data, request, 'feeds.discover', focus || 'general', `${candidates.length} feeds found, ${skipped.length} skipped`);
    return json({ candidates, skipped }, 200, { 'Cache-Control': 'no-store' });
}
