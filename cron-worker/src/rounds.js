// The scheduled collection run, written so it can be tested without the Workers runtime.
//
// The app's /api/cron/pull does the real work (news feeds, GNews, social, AI tagging, embeddings). Each call tags at most 72
// new articles and the app enforces a 60 second cooldown between pulls, so a big backlog is worked off over several calls.
// This function calls it, waits out the cooldown, and repeats until nothing is left to tag or `maxRounds` is reached.

export const COOLDOWN_WAIT = '70 seconds';

/**
 * @param env       needs APP_URL and CRON_SECRET
 * @param step      a Workflows step object ({ do, sleep }); tests pass a fake
 * @param fatal     builds an error that must not be retried (NonRetryableError in the Worker, plain Error in tests)
 * @param fetchFn   injectable for tests
 */
export async function runPullRounds({ env, step, fatal = (m) => new Error(m), fetchFn = fetch, maxRounds = 6 }) {
    if (!env.CRON_SECRET) throw fatal('CRON_SECRET is not set on this Worker. Set it with: npx wrangler secret put CRON_SECRET');
    if (!env.APP_URL) throw fatal('APP_URL is not set.');

    const callPull = async () => {
        let res;
        try {
            res = await fetchFn(`${String(env.APP_URL).replace(/\/$/, '')}/api/cron/pull`, {
                method: 'POST',
                headers: { 'X-Cron-Secret': env.CRON_SECRET, 'X-Requested-With': 'fetch' },
            });
        } catch (e) {
            throw new Error(`Could not reach the app: ${e && e.message}`); // retried
        }
        if (res.status === 404 || res.status === 401 || res.status === 403) {
            throw fatal(`The app refused the request (HTTP ${res.status}). Check that CRON_SECRET is the same on the Pages project and on this Worker, and that the Pages project has been redeployed since it was set.`);
        }
        if (!res.ok) throw new Error(`The app answered HTTP ${res.status}`); // retried
        const body = await res.json().catch(() => null);
        if (!body) throw new Error('The app returned an unreadable response');
        if (body.ok === false) throw new Error(`The pull reported an error: ${JSON.stringify(body.news && body.news.error ? body.news.error : body.social && body.social.error).slice(0, 160)}`);
        return body;
    };

    const rounds = [];
    for (let round = 1; round <= maxRounds; round++) {
        const r = await step.do(`pull-${round}`, { retries: { limit: 3, delay: '30 seconds', backoff: 'exponential' }, timeout: '3 minutes' }, callPull);
        rounds.push(r);
        // Stop when another pull just ran (cooldown), or nothing is left to tag.
        if (r.news.skipped || !(r.news.untaggedRemaining > 0) || round === maxRounds) break;
        await step.sleep(`cooldown-${round}`, COOLDOWN_WAIT);
    }

    const last = rounds[rounds.length - 1];
    return {
        rounds: rounds.length,
        newItems: rounds.reduce((n, r) => n + (r.news.newItems || 0), 0),
        tagged: rounds.reduce((n, r) => n + (r.news.tagged || 0), 0),
        newPosts: rounds.reduce((n, r) => n + (r.social.newPosts || 0), 0),
        untaggedRemaining: last.news.untaggedRemaining || 0,
        skippedForCooldown: !!last.news.skipped,
    };
}
