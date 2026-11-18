import { json } from '../../_lib/auth.js';
import { turnstileEnabled } from '../../_lib/turnstile.js';

// GET /api/auth/config -> { turnstileSiteKey } (null when the bot check is off). The site key is public by design.
export async function onRequestGet({ env }) {
    return json({ turnstileSiteKey: turnstileEnabled(env) ? env.TURNSTILE_SITE_KEY : null }, 200, { 'Cache-Control': 'no-store' });
}
