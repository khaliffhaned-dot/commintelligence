// Authorises scheduled jobs. The cron Worker calls /api/cron/* with a shared secret in the X-Cron-Secret header.
// Without CRON_SECRET configured the endpoints are off. The comparison hashes both values so timing does not leak the secret.
import { sha256 } from './intel.js';

export async function cronAuthorized(request, env) {
    if (!env.CRON_SECRET || String(env.CRON_SECRET).length < 24) return false;
    const given = request.headers.get('X-Cron-Secret') || '';
    if (!given) return false;
    const [a, b] = await Promise.all([sha256(given), sha256(String(env.CRON_SECRET))]);
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}
