import { json } from '../../_lib/intel.js';
import { runWebhookJobs } from '../../_lib/webhooks.js';

// POST /api/cron/webhooks   (header X-Cron-Secret)
// Retries webhook deliveries that are due and produces the events that come from data (article.matched, sentiment.alert, daily.digest).
// The regular /api/cron/pull run does this too, so a schedule is only needed if you want it on its own timing.
export async function onRequestPost({ env }) {
    return json({ ok: true, ...(await runWebhookJobs(env)) });
}
