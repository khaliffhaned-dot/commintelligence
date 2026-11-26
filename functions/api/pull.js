import { json } from '../_lib/intel.js';
import { embedPending } from '../_lib/semantic.js';
import { track } from '../_lib/metrics.js';
import { gnewsConfigured, fetchGNews } from '../_lib/gnews.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { fetchFeed, storeFresh, tagItems } from '../_lib/ingest.js';
import { archiveItems } from '../_lib/archive.js';

const COOLDOWN_SECONDS = 60;
const MAX_CLASSIFY_PER_PULL = 72;
const GNEWS_COOLDOWN_SECONDS = 5400;

export async function onRequestPost({ request, env, data }) {
    if (!(data && data.cron)) {
        const denied = requireOwner(data);
        if (denied) return denied;
    }
    if (!env.DB || !env.AI) return json({ error: 'Missing D1 (DB) or Workers AI (AI) binding.' }, 500);

    const now = Math.floor(Date.now() / 1000);
    const last = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_pull'").first();
    const age = last ? now - Number(last.value) : Infinity;
    if (age < COOLDOWN_SECONDS) {
        return json({ skipped: true, nextPullInSeconds: Math.ceil(COOLDOWN_SECONDS - age) });
    }
    await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('last_pull', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(String(now)).run();

    // Load active feeds from D1 (migration 0022). Hardcoded FEEDS removed so operators can manage sources without deploy.
    const { results: dbFeeds } = await env.DB.prepare(
        'SELECT id, name, url FROM feeds WHERE active = 1 ORDER BY name'
    ).all();

    if (!dbFeeds.length) {
        return json({ ok: true, warning: 'No active feeds configured. Add sources via /api/feeds.', fetchedFeeds: 0, newItems: 0 });
    }

    // Fetch every active feed; each one records its own health on the feeds table so dead sources are visible.
    const feedResults = await Promise.allSettled(dbFeeds.map((f) => fetchFeed(env, f, now)));

    const failed = feedResults.filter((r) => r.status === 'rejected');
    const feedErrorSamples = [...new Set(failed.map((r) => String(r.reason && r.reason.message)))].slice(0, 3);
    const articles = feedResults.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));

    let gnews = { configured: false };
    if (gnewsConfigured(env)) {
        const lg = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_gnews'").first();
        if (lg && now - Number(lg.value) < GNEWS_COOLDOWN_SECONDS) {
            gnews = { configured: true, skipped: true, nextInSeconds: GNEWS_COOLDOWN_SECONDS - (now - Number(lg.value)) };
        } else {
            await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('last_gnews', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(now)).run();
            const g = await fetchGNews(env);
            articles.push(...g.articles);
            gnews = { configured: true, found: g.articles.length, filteredOut: g.filteredOut, errors: g.errors };
        }
    }

    const fresh = await storeFresh(env, articles, now);
    const { tagged, aiFailures, taggedIds } = await tagItems(env, { limit: MAX_CLASSIFY_PER_PULL });
    // The all-time archive (off unless COVERAGE_ARCHIVE=on). It never throws, so it cannot fail the pull.
    const archive = await archiveItems(env, taggedIds);
    const left = await env.DB.prepare('SELECT COUNT(*) AS n FROM items WHERE classified = 0 OR audience IS NULL').first();

    let embedded = 0, embedError = null;
    try { embedded = await embedPending(env); } catch (e) { embedError = String((e && e.message) || e).slice(0, 120); console.error('embedding failed', embedError); }
    track(env, 'pull', [], [fresh.length, tagged, embedded, failed.length, aiFailures], data && data.auth ? data.auth.org.id : 'system');
    if (data && data.auth) await auditAs(env, data, request, 'news.pull', null, `${fresh.length} new articles from ${dbFeeds.length - failed.length}/${dbFeeds.length} feeds`);

    return json({
        ok: true,
        fetchedFeeds: dbFeeds.length - failed.length,
        failedFeeds: failed.length,
        totalActiveFeeds: dbFeeds.length,
        gnews,
        feedErrorSamples,
        newItems: fresh.length,
        tagged,
        untaggedRemaining: left.n,
        embedded,
        embedError,
        aiFailures,
        ...(archive.enabled ? { archived: archive.sent, archiveError: archive.error || null } : {}),
    });
}
