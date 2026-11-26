import { json } from '../../_lib/intel.js';
import { liveAlertsOn, processCoverageEvents, MAX_EVENTS_PER_CALL } from '../../_lib/livealerts.js';

// POST /api/cron/alerts { events: [...] }   (header X-Cron-Secret; called by cron-worker/src/alerts.js)
// One batch of coverage events read from the K2 stream's subscription. Matches them to client watchlists and records live alerts
// (see functions/_lib/livealerts.js and docs/LIVE-ALERTS.md). A 200 tells the Worker to acknowledge the batch; a 500 (the database failed)
// makes it release the batch so K2 delivers it again. With LIVE_ALERTS off it does nothing and answers { skipped: 'off' }.
export async function onRequestPost({ request, env }) {
    if (!liveAlertsOn(env)) return json({ ok: true, skipped: 'off' });
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Send JSON: { events: [...] }.' }, 400); }
    if (!body || !Array.isArray(body.events)) return json({ error: 'Send JSON: { events: [...] }.' }, 400);
    if (body.events.length > MAX_EVENTS_PER_CALL) return json({ error: `Send at most ${MAX_EVENTS_PER_CALL} events at a time.` }, 400);
    try {
        return json({ ok: true, ...(await processCoverageEvents(env, body.events)) });
    } catch (e) {
        console.error('live alerts failed', e && e.message);
        return json({ ok: false, error: 'The alerts could not be recorded. The batch will be delivered again.' }, 500);
    }
}
