import { json } from '../../_lib/auth.js';
import { turnstileEnabled } from '../../_lib/turnstile.js';
import { googleConfigured } from '../../_lib/google.js';

// GET /api/auth/config -> { turnstileSiteKey, googleClientId } (each null when that feature is off). Both values are public by design.
export async function onRequestGet({ env }) {
    return json({
        turnstileSiteKey: turnstileEnabled(env) ? env.TURNSTILE_SITE_KEY : null,
        googleClientId: googleConfigured(env) ? env.GOOGLE_CLIENT_ID.trim() : null,
    }, 200, { 'Cache-Control': 'no-store' });
}
