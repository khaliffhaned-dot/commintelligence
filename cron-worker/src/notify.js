// Tells the live hub that new coverage has arrived. Never throws and never waits long: a failed notification must not fail a collection job.
export async function notifyHub(env, kind, n = 1) {
    try {
        if (!env.LIVE_HUB || !n) return false;
        const stub = env.LIVE_HUB.get(env.LIVE_HUB.idFromName('main'));
        await stub.fetch('https://hub/publish', { method: 'POST', body: JSON.stringify({ type: 'coverage', kind, n, at: Math.floor(Date.now() / 1000) }) });
        return true;
    } catch (e) { console.warn('live hub notify failed', String((e && e.message) || e).slice(0, 120)); return false; }
}
