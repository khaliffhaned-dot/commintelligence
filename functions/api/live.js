import { json } from '../_lib/intel.js';

// GET /api/live (WebSocket): a signed-in browser listens for "new coverage" messages, so it learns of a story the moment it is stored instead of
// asking every 30 seconds. The hub lives in the cron Worker (binding LIVE_HUB). Without the binding this answers { live: false } and the browser
// keeps polling. The socket must come from this site's own page (Origin is checked), and the message holds no headlines.
export async function onRequestGet({ request, env }) {
    if (!env.LIVE_HUB) return json({ live: false }, 404);
    if (request.headers.get('Upgrade') !== 'websocket') return json({ live: true, note: 'Connect with a WebSocket.' });
    const origin = request.headers.get('Origin');
    if (!origin || new URL(origin).host !== new URL(request.url).host) return json({ error: 'Forbidden.' }, 403);
    return env.LIVE_HUB.get(env.LIVE_HUB.idFromName('main')).fetch(request);
}
