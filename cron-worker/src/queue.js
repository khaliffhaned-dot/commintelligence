// The consumer for the TASKS queue ("commet-tasks"): does one collection job at a time. A Pages Function can only send to a queue, so the
// consumer lives here, in the Worker. The jobs are queued by functions/_lib/pullqueue.js; the steps themselves are shared with the direct pull
// (functions/_lib/ingest.js) so the two cannot drift apart.
//
// A job that throws is retried after a growing pause. After MAX_ATTEMPTS it is written to the failed_jobs table and acknowledged, so a failure
// is visible and a job is never lost or retried forever. Written without the Workers runtime so it can be tested.
import { fetchFeed, storeFresh, tagItems } from '../../functions/_lib/ingest.js';
import { embedPending } from '../../functions/_lib/semantic.js';
import { gnewsConfigured, fetchGNews } from '../../functions/_lib/gnews.js';
import { track } from '../../functions/_lib/metrics.js';
import { archiveItems } from '../../functions/_lib/archive.js';
import { notifyHub } from './notify.js';
import { ingestPage } from '../../functions/_lib/pagereader.js';
import { fetchInstagram, instagramConfigured, checkTelegramChannel, recordChannelHealth, fetchThreads, matches, storeSocial, tagSocial, threadsConfigured, watchTerms } from '../../functions/_lib/livesources.js';

export const MAX_ATTEMPTS = 3;
const GNEWS_COOLDOWN_SECONDS = 5400;
const TAG_BACKLOG = 72;

/** 30s after the first failure, 60s after the second, doubling after that, never more than 15 minutes. */
export const backoffSeconds = (attempt) => Math.min(30 * 2 ** (attempt - 1), 900);

/** A job that can never succeed (unknown type, malformed): no point retrying it. */
export class PermanentJobError extends Error {}

const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u);

/** Runs one job. Returns a summary; throws to have it retried (or PermanentJobError to give up at once). */
export async function processJob(env, job, { now = Math.floor(Date.now() / 1000), fetchFn = fetch } = {}) {
    if (!job || typeof job !== 'object' || typeof job.type !== 'string') throw new PermanentJobError('The job has no type.');

    if (job.type === 'feed') {
        if (typeof job.feedId !== 'string' || !isHttp(job.url)) throw new PermanentJobError('The feed job is missing its feed id or address.');
        // Read the feed again: it may have been switched off or removed since the job was queued.
        const feed = await env.DB.prepare('SELECT id, name, url, active FROM feeds WHERE id = ?').bind(job.feedId).first();
        if (!feed || !feed.active) return { skipped: 'feed is gone or switched off' };
        const articles = await fetchFeed(env, feed, now, fetchFn); // throws on an unreadable feed: retried
        const fresh = await storeFresh(env, articles, now);
        const { tagged, aiFailures, taggedIds } = await tagItems(env, { ids: fresh.map((f) => f.id) });
        await archiveItems(env, taggedIds); // off unless COVERAGE_ARCHIVE=on; never throws
        let embedded = 0;
        try { embedded = await embedPending(env); } catch (e) { console.error('embedding failed', e && e.message); } // the top-up job retries this
        track(env, 'queue.job', ['feed', feed.name, 'ok'], [fresh.length, tagged, embedded, aiFailures]);
        await notifyHub(env, 'news', fresh.length);
        return { feed: feed.name, fetched: articles.length, newItems: fresh.length, tagged, embedded };
    }

    if (job.type === 'gnews') {
        if (!gnewsConfigured(env)) return { skipped: 'GNews is not configured on this Worker' };
        const last = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_gnews'").first();
        if (last && now - Number(last.value) < GNEWS_COOLDOWN_SECONDS) return { skipped: 'GNews cooldown' };
        await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('last_gnews', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(now)).run();
        const g = await fetchGNews(env);
        const fresh = await storeFresh(env, g.articles, now);
        const { tagged, taggedIds } = await tagItems(env, { ids: fresh.map((f) => f.id) });
        await archiveItems(env, taggedIds);
        track(env, 'queue.job', ['gnews', 'gnews', 'ok'], [fresh.length, tagged, 0, 0]);
        await notifyHub(env, 'news', fresh.length);
        return { found: g.articles.length, newItems: fresh.length, tagged };
    }

    if (job.type === 'tag') { // the backlog: whatever earlier jobs could not tag
        const { tagged, aiFailures, taggedIds } = await tagItems(env, { limit: TAG_BACKLOG });
        await archiveItems(env, taggedIds);
        track(env, 'queue.job', ['tag', 'backlog', 'ok'], [0, tagged, 0, aiFailures]);
        return { tagged, aiFailures };
    }

    if (job.type === 'embed') {
        const embedded = await embedPending(env);
        track(env, 'queue.job', ['embed', 'index', 'ok'], [0, 0, embedded, 0]);
        return { embedded };
    }

    // Live social sources (queued every minute by live.js). Each stores what it finds and tags it straight away.
    if (job.type === 'threads') {
        if (!threadsConfigured(env)) return { skipped: 'Threads is not configured on this Worker' };
        if (typeof job.term !== 'string' || job.term.length < 3) throw new PermanentJobError('The Threads job has no search term.');
        const posts = await fetchThreads(env, job.term, fetchFn); // throws on an error answer: retried
        const added = await storeSocial(env, posts, now);
        const tagged = added ? await tagSocial(env, 24) : 0;
        track(env, 'queue.job', ['threads', 'search', 'ok'], [added, tagged, 0, 0]);
        await notifyHub(env, 'social', added);
        return { found: posts.length, added, tagged };
    }

    if (job.type === 'instagram') {
        if (!instagramConfigured(env)) return { skipped: 'Instagram is not configured on this Worker' };
        if (typeof job.term !== 'string' || job.term.length < 3) throw new PermanentJobError('The Instagram job has no search term.');
        const posts = await fetchInstagram(env, job.term, fetchFn);
        const added = await storeSocial(env, posts, now);
        const tagged = added ? await tagSocial(env, 24) : 0;
        track(env, 'queue.job', ['instagram', 'hashtag', 'ok'], [added, tagged, 0, 0]);
        await notifyHub(env, 'social', added);
        return { found: posts.length, added, tagged };
    }

    if (job.type === 'telegram-public') {
        if (typeof job.handle !== 'string' || !/^[A-Za-z0-9_]{4,32}$/.test(job.handle)) throw new PermanentJobError('The Telegram job has no valid channel name.');
        const terms = await watchTerms(env);
        const seen = await checkTelegramChannel(job.handle, fetchFn);
        const posts = seen.posts.filter((p) => matches(p.text, terms));
        await recordChannelHealth(env, seen, posts.length, now);
        if (!seen.ok) throw new Error(seen.error); // retried, and the health row shows it
        const added = await storeSocial(env, posts, now);
        const tagged = added ? await tagSocial(env, 24) : 0;
        track(env, 'queue.job', ['telegram', job.handle, 'ok'], [added, tagged, 0, 0]);
        await notifyHub(env, 'social', added);
        return { channel: job.handle, added, tagged };
    }

    if (job.type === 'page') {
        if (!isHttp(job.url)) throw new PermanentJobError('The page job has no address.');
        const r = await ingestPage(env, job.url, { fetchFn, now });
        track(env, 'queue.job', ['page', new URL(job.url).host, 'ok'], [r.added || 0, r.tagged || 0, 0, 0]);
        await notifyHub(env, 'news', r.added || 0);
        return r;
    }

    if (job.type === 'social-tag') {
        const tagged = await tagSocial(env, 36);
        track(env, 'queue.job', ['social-tag', 'backlog', 'ok'], [0, tagged, 0, 0]);
        return { tagged };
    }

    throw new PermanentJobError(`Unknown job type "${String(job.type).slice(0, 40)}".`);
}

/** Writes the job to failed_jobs. Throws if it cannot, so the caller keeps the message instead of losing it. */
async function recordFailure(env, queue, body, error, attempts) {
    await env.DB.prepare('INSERT INTO failed_jobs (id, queue, payload, error, attempts, failed_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), String(queue || 'commet-tasks'), JSON.stringify(body ?? null).slice(0, 4000), String((error && error.message) || error).slice(0, 500), attempts, new Date().toISOString()).run();
}

/** The queue() handler: `batch.messages` each have body, attempts, ack() and retry({ delaySeconds }). */
export async function handleBatch(batch, env, opts = {}) {
    const summary = { done: 0, retried: 0, failed: 0 };
    for (const msg of batch.messages) {
        const attempts = msg.attempts || 1;
        try {
            await processJob(env, msg.body, opts);
            msg.ack();
            summary.done++;
        } catch (e) {
            const permanent = e instanceof PermanentJobError;
            if (!permanent && attempts < MAX_ATTEMPTS) {
                msg.retry({ delaySeconds: backoffSeconds(attempts) });
                summary.retried++;
                console.warn('queue job failed, will retry', attempts, String((e && e.message) || e).slice(0, 160));
                continue;
            }
            try {
                await recordFailure(env, batch.queue, msg.body, e, attempts);
                track(env, 'queue.job', [String((msg.body && msg.body.type) || 'unknown'), 'dead', 'failed'], [attempts]);
                msg.ack();
                summary.failed++;
            } catch (dbError) {
                // Could not even record it: keep the message rather than lose it. The queue will deliver it again.
                console.error('could not record a failed job', dbError && dbError.message);
                msg.retry({ delaySeconds: 60 });
                summary.retried++;
            }
        }
    }
    return summary;
}
