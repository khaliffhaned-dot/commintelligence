// A short-lived cache for dashboard numbers that are the same for every organisation (they are computed from the shared stored news).
// It uses the KV binding CACHE; without it, or if KV fails, the numbers are simply computed each time, so this can never break a screen.
//
// The key includes the time of the last news pull, so a fresh pull shows up at once instead of waiting for the cache to expire.
// Never put anything organisation-specific (objectives, tag reviews, risk thresholds, WhatsApp) behind this.
export const TTL_SECONDS = 300;

export async function sharedCache(env, name, compute, ttl = TTL_SECONDS) {
    if (!env.CACHE) return compute();
    let key = null;
    try {
        const last = await env.DB.prepare("SELECT value FROM meta WHERE key = 'last_pull'").first();
        key = `shared:${name}:${last ? last.value : 0}`;
        const hit = await env.CACHE.get(key, 'json');
        if (hit) return hit;
    } catch (e) {
        console.error('cache read failed', e && e.message);
    }
    const value = await compute();
    if (key) {
        try { await env.CACHE.put(key, JSON.stringify(value), { expirationTtl: Math.max(60, ttl) }); }
        catch (e) { console.error('cache write failed', e && e.message); } // KV allows about one write per second per key
    }
    return value;
}
