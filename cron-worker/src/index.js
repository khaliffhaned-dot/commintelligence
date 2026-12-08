// Scheduled collection for the app. A Cron Trigger starts a Workflow run; the Workflow asks the app to pull and tag coverage,
// retrying with back-off, and keeps going until the tagging backlog is cleared. The app does the actual work (see rounds.js).
// When the app is switched to the queue pipeline (QUEUE_PIPELINE=1), it queues one job per feed on commet-tasks instead, and this Worker
// is the consumer that does them (see queue.js). A second, daily trigger asks the app to back up its data (see jobs.js).
import { WorkflowEntrypoint } from 'cloudflare:workers';
import { NonRetryableError } from 'cloudflare:workflows';
import { runPullRounds } from './rounds.js';
import { handleBatch } from './queue.js';
import { callCron, jobFor } from './jobs.js';
import { drainAlerts } from './alerts.js';
import { runLive } from './live.js';
import { handleEmail } from './email.js';
export { LiveStream } from './stream.js';
export { LiveHub } from './hub.js';
import { runSpikes } from '../../functions/_lib/spike.js';
import { notifyHub } from './notify.js';

export class NewsWorkflow extends WorkflowEntrypoint {
    async run(_event, step) {
        return runPullRounds({ env: this.env, step, fatal: (m) => new NonRetryableError(m) });
    }
}

export default {
    // Fires on the schedules in wrangler.jsonc: every 5 minutes (news) and once a day (backup).
    async scheduled(controller, env, ctx) {
        // Live crisis alerts (only when LIVE_ALERTS=on and the one-minute trigger was added; see docs/LIVE-ALERTS.md).
        if (jobFor(controller) === 'alerts') {
            // Spike rules: every five minutes. A rule that fires also tells open browsers.
            if (new Date().getUTCMinutes() % 5 === 0) ctx.waitUntil(runSpikes(env).then((r) => { if (r.fired) return notifyHub(env, 'spike', r.fired); }, (e) => console.error('spike rules failed', e && e.message)));
            if (new Date().getUTCMinutes() % 5 === 0) ctx.waitUntil(runLive(env).then((r) => { if (!r.skipped && (r.error || r.streamError)) console.warn('live sources', JSON.stringify(r)); }, (e) => console.error('live sources failed', e && e.message)));
            ctx.waitUntil(drainAlerts(env).then(
                (r) => { if (!r.skipped && (r.batches || r.error)) console.log('live alerts', JSON.stringify(r).slice(0, 300)); },
                (e) => console.error('live alerts failed', e && e.message),
            ));
            return;
        }
        if (jobFor(controller) === 'backup') {
            ctx.waitUntil(callCron(env, '/api/cron/backup').then(
                (r) => console.log('daily backup', JSON.stringify(r).slice(0, 300)),
                (e) => console.error('daily backup failed', e && e.message),
            ));
            return;
        }
        // Once an hour (the first five-minute run of each hour), save new client mentions to Clippings.
        if (new Date().getUTCMinutes() < 5) ctx.waitUntil(callCron(env, '/api/cron/auto-clip').then((r) => console.log('auto-clip', JSON.stringify(r).slice(0, 200)), (e) => console.error('auto-clip failed', e && e.message)));
        ctx.waitUntil(env.NEWS_WORKFLOW.create({ params: { trigger: 'cron' } }));
    },
    // Collection jobs queued by the app. Each message is retried with a growing pause, then recorded in failed_jobs.
    async queue(batch, env) {
        await handleBatch(batch, env);
    },
    // Mail routed to this Worker (Cloudflare Email Routing). Off unless EMAIL_INTAKE=on; see docs/LIVE-SOURCES.md.
    async email(message, env) {
        try { const r = await handleEmail(message, env); console.log('email intake', JSON.stringify(r)); } catch (e) { console.error('email intake failed', e && e.message); throw e; }
    },
    // No public endpoints: the old /create route let anyone start runs and spend quota, so it is gone.
    async fetch() { return new Response('Not found.', { status: 404 }); },
};
