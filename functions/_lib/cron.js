// Authorises scheduled jobs and machine-to-machine endpoints. The cron Worker calls /api/cron/* with a shared secret in the
// X-Cron-Secret header; /api/vision/* takes the same secret as `Authorization: Bearer <secret>`.
// Without CRON_SECRET configured the endpoints are off. The comparison hashes both values so timing does not leak the secret.
import { sha256 } from './intel.js';

async function matchesCronSecret(given, env) {
    if (!env.CRON_SECRET || String(env.CRON_SECRET).length < 24) return false; // fail closed: no secret means the endpoints are off
    if (!given) return false;
    const [a, b] = await Promise.all([sha256(given), sha256(String(env.CRON_SECRET))]);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

export async function cronAuthorized(request, env) {
    return matchesCronSecret(request.headers.get('X-Cron-Secret') || '', env);
}

/** The same shared secret presented as `Authorization: Bearer <secret>`. Fails closed. */
export async function bearerAuthorized(request, env) {
    const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') || '');
    return matchesCronSecret(m ? m[1] : '', env);
}
