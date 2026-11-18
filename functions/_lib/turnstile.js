// Cloudflare Turnstile (bot check) for sign-up. It is OFF until both TURNSTILE_SITE_KEY (public) and TURNSTILE_SECRET (secret) are set,
// so deploying this changes nothing by itself. Once on, a sign-up without a valid token is refused.
export const turnstileEnabled = (env) => !!(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET);

/** True when the token is valid. Fails closed (false) if Cloudflare cannot be reached, because the check is on. */
export async function verifyTurnstile(env, token, ip, hostname) {
    if (!turnstileEnabled(env)) return true;
    if (!token || typeof token !== 'string' || token.length > 2048) return false;
    try {
        const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
        if (ip && ip !== 'unknown') body.set('remoteip', ip);
        const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: AbortSignal.timeout(5000) });
        const d = await r.json();
        // The token must have been issued for this site, not for another page that uses the same widget.
        return !!d && d.success === true && (!hostname || !d.hostname || d.hostname === hostname);
    } catch (e) {
        console.error('turnstile verify failed', e && e.message);
        return false;
    }
}
