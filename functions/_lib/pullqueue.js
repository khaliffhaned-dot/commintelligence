// The queue side of collecting news. Instead of one request that reads every feed, tags and embeds, the scheduled pull queues one job per
// feed on the TASKS queue; the consumer (cron-worker/src/queue.js) does each one with its own retries. This is the producer.
//
// Off unless QUEUE_PIPELINE=1 and the TASKS queue is bound, so deploying this changes nothing until you turn it on.
// A Pages Function can only SEND to a queue; the consumer has to be a Worker, which is why it lives in cron-worker/.
import { gnewsConfigured } from './gnews.js';

export const QUEUE_COOLDOWN_SECONDS = 60; // the same pause the direct pull keeps between runs
const SEND_LIMIT = 100;                   // a queue accepts at most 100 messages in one sendBatch
const TAG_DELAY_SECONDS = 90;             // the tagging backlog and the embedding top-up run after the feed jobs have stored their articles
const EMBED_DELAY_SECONDS = 150;

export const queueEnabled = (env) => env.QUEUE_PIPELINE === '1' && !!env.TASKS && typeof env.TASKS.sendBatch === 'function';

/**
 * Queues the jobs for one collection run. Returns the same shape the direct pull returns to /api/cron/pull (so the scheduler works
 * unchanged), plus `queued`. Throws if the queue cannot be written to: the caller then runs the direct pull, so collection never stops.
 */
export async function enqueuePull(env, now = Math.floor(Date.now() / 1000)) {
    const last = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_pull'").first();
    const age = last ? now - Number(last.value) : Infinity;
    if (age < QUEUE_COOLDOWN_SECONDS) return { skipped: true, nextPullInSeconds: Math.ceil(QUEUE_COOLDOWN_SECONDS - age) };

    const { results: feeds } = await env.DB.prepare('SELECT id, name, url FROM feeds WHERE active = 1 ORDER BY name').all();
    const jobs = feeds.map((f) => ({ body: { type: 'feed', feedId: f.id, name: f.name, url: f.url }, contentType: 'json' }));
    if (gnewsConfigured(env)) jobs.push({ body: { type: 'gnews' }, contentType: 'json' });
    jobs.push({ body: { type: 'tag' }, contentType: 'json', delaySeconds: TAG_DELAY_SECONDS });
    jobs.push({ body: { type: 'embed' }, contentType: 'json', delaySeconds: EMBED_DELAY_SECONDS });

    for (let i = 0; i < jobs.length; i += SEND_LIMIT) await env.TASKS.sendBatch(jobs.slice(i, i + SEND_LIMIT));
    // The pause starts only once the jobs are safely queued: if the send fails, the direct pull that takes over is not told to wait.
    await env.DB.prepare("INSERT INTO meta (key, value) VALUES ('last_pull', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(String(now)).run();

    // The scheduler stops asking for more rounds when nothing is left to tag: the consumer clears the backlog on its own, so it is 0 here.
    return { skipped: false, nextPullInSeconds: 0, newItems: 0, tagged: 0, untaggedRemaining: 0, queued: jobs.length, mode: 'queue' };
}
