import { json } from '../../_lib/intel.js';
import { pruneExpired } from '../../_lib/auth.js';
import { purgeArchivedClients } from '../../_lib/clientstore.js';
import { enqueuePull, queueEnabled } from '../../_lib/pullqueue.js';
import { onRequestPost as pullNews } from '../pull.js';
import { onRequestPost as pullSocial } from '../pull-social.js';
import { runWebhookJobs } from '../../_lib/webhooks.js';

// POST /api/cron/pull   (header X-Cron-Secret; see functions/api/_middleware.js and cron-worker/)
// Runs the news pull and the social pull on a schedule, then clears expired sessions and tokens. The pulls keep their own
// cooldowns, so calling this more often than they allow is harmless.
// With QUEUE_PIPELINE=1 (and the TASKS queue bound) the news pull queues one job per feed instead of doing everything in this request;
// if the queue cannot be written to, it falls back to the direct pull, so collection never stops because of the queue.
export async function onRequestPost({ env }) {
    const data = { cron: true };
    const read = async (res) => { try { return await res.json(); } catch { return { error: 'unreadable response' }; } };
    let news;
    if (queueEnabled(env)) {
        try { news = await enqueuePull(env); }
        catch (e) { console.error('queueing failed, running the direct pull', e && e.message); }
    }
    if (!news) news = await read(await pullNews({ env, data }));
    const social = await read(await pullSocial({ env, data }));
    let pruned = true;
    try { await pruneExpired(env); } catch (e) { pruned = false; console.error('prune failed', e && e.message); }
    // Clients archived for more than 30 days are permanently deleted (with everything that belongs to them).
    try { await purgeArchivedClients(env); } catch (e) { pruned = false; console.error('client purge failed', e && e.message); }
    // Webhook retries and the data-driven events ride on this run; they never affect whether collection is reported as healthy.
    let webhooks = null;
    try { webhooks = await runWebhookJobs(env); } catch (e) { console.error('webhook jobs failed', e && e.message); }
    return json({
        ok: !news.error && !social.error,
        news: news.error ? { error: String(news.error).slice(0, 160) } : { skipped: !!news.skipped, nextPullInSeconds: news.nextPullInSeconds ?? 0, newItems: news.newItems ?? 0, tagged: news.tagged ?? 0, untaggedRemaining: news.untaggedRemaining ?? 0, ...(news.queued !== undefined ? { queued: news.queued, mode: 'queue' } : {}) },
        social: social.error ? { error: String(social.error).slice(0, 160) } : { skipped: !!social.skipped, configured: social.configured !== false, newPosts: social.newPosts ?? 0 },
        pruned,
        webhooks,
    });
}
