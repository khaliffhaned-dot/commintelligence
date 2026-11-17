// Calls the app's scheduled-job endpoint. The shared secret is a Worker secret named CRON_SECRET.
async function runPull(env) {
    if (!env.CRON_SECRET) throw new Error('CRON_SECRET is not set on the cron Worker.');
    const res = await fetch(`${env.APP_URL}/api/cron/pull`, {
        method: 'POST',
        headers: { 'X-Cron-Secret': env.CRON_SECRET, 'X-Requested-With': 'fetch' },
    });
    const body = await res.text();
    // Log the outcome only (counts and errors); the response never contains secrets or user data.
    console.log('cron pull', res.status, body.slice(0, 400));
    if (!res.ok) throw new Error(`Pull failed with HTTP ${res.status}`);
}

export default {
    async scheduled(_event, env, ctx) { ctx.waitUntil(runPull(env)); },
    // Visiting the Worker's URL does nothing; it only runs on its schedule.
    async fetch() { return new Response('Scheduled worker. Nothing to see here.', { status: 404 }); },
};
