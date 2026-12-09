// Telegram bot webhook. A bot added to a channel or group posts every message here the moment it is written.
// Lives outside /api/ like the WhatsApp hook: Telegram sends no session cookie, so the secret token header is what authenticates it.
// Off (404) until TELEGRAM_WEBHOOK_SECRET is set. Only messages that mention a watched client or term are stored.
import { json } from '../_lib/intel.js';
import { safeEqual } from '../_lib/whatsapp.js';
import { matches, parseTelegramUpdate, storeSocial, tagSocial, watchTerms } from '../_lib/livesources.js';

const MAX_BODY = 64 * 1024;

export async function onRequestPost({ request, env, waitUntil }) {
    if (!env.TELEGRAM_WEBHOOK_SECRET) return json({ error: 'Not found.' }, 404);
    if (!(await safeEqual(request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', env.TELEGRAM_WEBHOOK_SECRET))) return json({ error: 'Forbidden.' }, 403);
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ ok: true, ignored: true });
    let update;
    try { update = JSON.parse(raw); } catch { return json({ ok: true, ignored: true }); }
    try {
        const terms = await watchTerms(env);
        const posts = parseTelegramUpdate(update).filter((p) => matches(p.text, terms));
        const added = await storeSocial(env, posts);
        if (added && waitUntil) waitUntil(tagSocial(env, 12).catch(() => {}));
        return json({ ok: true, stored: added });
    } catch (e) {
        console.error('telegram ingest failed', e && e.message);
        return json({ ok: true, error: 'ingest failed' }); // still 200: Telegram would only retry the same message
    }
}
