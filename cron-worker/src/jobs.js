// What each scheduled trigger does, written without the Workers runtime so it can be tested.

/** The daily backup: 19:00 UTC, which is 03:00 in Malaysia. Must match the second entry in wrangler.jsonc "triggers". */
export const BACKUP_CRON = '0 19 * * *';

/** The live alerts consumer (every minute; see alerts.js). Only fires once this schedule is added to wrangler.jsonc "triggers". */
export const ALERTS_CRON = '* * * * *';

/** Which job a Cron Trigger event is for. The other trigger (every 30 minutes) is the news collection. */
export const jobFor = (controller) => (controller && controller.cron === BACKUP_CRON ? 'backup' : controller && controller.cron === ALERTS_CRON ? 'alerts' : 'news');

class PermanentError extends Error {}

/**
 * Calls one of the app's cron endpoints with the shared secret and retries a few times with a growing pause (5s, then 15s).
 * A refusal (401, 403, 404) means the secret is wrong or missing on one side: retrying cannot help, so it fails at once and says why.
 */
export async function callCron(env, path, { fetchFn = fetch, attempts = 3, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    if (!env.CRON_SECRET) throw new Error('CRON_SECRET is not set on this Worker.');
    if (!env.APP_URL) throw new Error('APP_URL is not set.');
    let last;
    for (let i = 1; i <= attempts; i++) {
        try {
            const res = await fetchFn(`${String(env.APP_URL).replace(/\/$/, '')}${path}`, { method: 'POST', headers: { 'X-Cron-Secret': env.CRON_SECRET, 'X-Requested-With': 'fetch' } });
            if (res.ok) return await res.json().catch(() => ({}));
            if ([401, 403, 404].includes(res.status)) throw new PermanentError(`The app refused the request (HTTP ${res.status}). Check that CRON_SECRET is the same on the Pages project and on this Worker, and that Pages was redeployed after it was set.`);
            last = new Error(`The app answered HTTP ${res.status}`);
        } catch (e) {
            if (e instanceof PermanentError) throw e;
            last = e;
        }
        if (i < attempts) await wait(5000 * 3 ** (i - 1));
    }
    throw last;
}
