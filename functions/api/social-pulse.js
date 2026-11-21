import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { loadClient } from '../_lib/clientaccess.js';
import { effectivePlan } from '../_lib/plans.js';
import { parseStored } from '../_lib/watchlist.js';
import { CACHE_SECONDS, SocialError, configured, fetchPosts, fetchTopic, lookalikeSettings, topicSlug } from '../_lib/social-buzz.js';

export const TRIAL_DAILY_LOOKUPS = 5;

// GET /api/social-pulse?clientId=...[&term=...]  -> live global social buzz for the client's name (or one of its watchlist terms)
// Cached for 30 minutes per topic (every call costs a credit) and limited per organisation. Global data: small local brands may show nothing.
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const u = new URL(request.url);
    const clientId = u.searchParams.get('clientId');
    if (!clientId) return json({ error: 'Missing clientId.' }, 400);
    const client = await loadClient(env, data.auth, clientId, { columns: 'id, name, watchlist' });
    if (!client) return json({ error: 'Not found.' }, 404);
    if (!configured(env)) {
        // An owner is told exactly what this deployment can see, so a typo, a stray space or the wrong environment shows up at once.
        const seen = lookalikeSettings(env), empty = typeof env.LUNARCRUSH_API_KEY === 'string';
        const hint = data.auth.role === 'owner'
            ? (empty ? 'LUNARCRUSH_API_KEY exists on this site but is empty. Re-enter its value and redeploy.'
                : seen.length ? `This site does not have LUNARCRUSH_API_KEY. It does have: ${seen.join(', ')}. Check the spelling.`
                : 'This site does not have a setting named LUNARCRUSH_API_KEY. In Cloudflare, add it to the Production list of the Pages project that serves this site, then redeploy.')
            : undefined;
        return json({ error: 'Social buzz is not set up yet. An administrator needs to add the social data key.', code: 'not_configured', ...(hint ? { hint } : {}) }, 503);
    }

    // Only the client's own name or one of its saved terms can be looked up, never a free-typed topic.
    const wl = parseStored(client.watchlist);
    const allowed = [client.name, ...(wl ? wl.include : [])];
    const term = u.searchParams.get('term');
    const chosen = term ? allowed.find((t) => t.toLowerCase() === term.toLowerCase()) : client.name;
    if (!chosen) return json({ error: 'That name is not on this client\'s watchlist.' }, 400);
    const slug = topicSlug(chosen);
    if (!slug) return json({ error: 'That name cannot be looked up.' }, 400);

    const wantPosts = u.searchParams.get('posts') === '1'; // the top posts behind the numbers, with links
    const key = `${wantPosts ? 'social-posts' : 'social'}:${slug}`;
    let hit = null;
    if (env.CACHE) { try { hit = await env.CACHE.get(key, 'json'); } catch { /* look it up instead */ } }
    if (hit) return json({ ...hit, term: chosen, cached: true }, 200, { 'Cache-Control': 'no-store' });

    // Each person on a trial account gets 5 lookups a day (each one costs a credit). Results reused from the cache above are free and do not count.
    if (effectivePlan(data.auth.org) === 'trial' && !(await allowAttempt(env, `social-day:${orgId}:${data.auth.user.id}`, TRIAL_DAILY_LOOKUPS, 86400))) {
        return json({ error: `On a trial you can check social buzz ${TRIAL_DAILY_LOOKUPS} times a day, and your checks for today are used up. Try again tomorrow, or upgrade for more.`, code: 'trial_daily_limit', limit: TRIAL_DAILY_LOOKUPS }, 429);
    }
    if (!(await allowAttempt(env, `social:${orgId}`, 30, 3600))) return json({ error: 'Social buzz limit reached (30 checks an hour). Try again later.' }, 429);
    let result;
    try { result = wantPosts ? { posts: await fetchPosts(env, slug) } : await fetchTopic(env, slug); }
    catch (e) { if (e instanceof SocialError) return json({ error: e.message }, e.status); console.error('social pulse failed', e && e.message); return json({ error: 'Social buzz could not be loaded.' }, 502); }
    const out = { ...result, fetchedAt: Math.floor(Date.now() / 1000) };
    if (env.CACHE) { try { await env.CACHE.put(key, JSON.stringify(out), { expirationTtl: CACHE_SECONDS }); } catch { /* not cached */ } }
    return json({ ...out, term: chosen, cached: false }, 200, { 'Cache-Control': 'no-store' });
}
