import { json } from '../../_lib/intel.js';
import { runAutoClip } from '../../_lib/autoclip.js';

// POST /api/cron/auto-clip   (header X-Cron-Secret; called hourly by cron-worker/)
// Saves every new story that matches a client's watchlist to Clippings for that client (see _lib/autoclip.js). Safe to run again: stories already clipped are skipped.
export async function onRequestPost({ env }) {
    try {
        return json({ ok: true, ...(await runAutoClip(env)) });
    } catch (e) {
        console.error('auto-clip failed', e && e.message);
        return json({ ok: false, error: 'Auto-clip did not finish.' }, 500);
    }
}
