import { json } from '../_lib/intel.js';
import { mfaConfigured } from '../_lib/totp.js';
import { cronAuthorized } from '../_lib/cron.js';
import { runAIDetailed } from '../_lib/airun.js';
import { MODEL_MAP } from '../_lib/ai-router.js';

// GET /api/health  (public, no session)
// For uptime monitors, the /status page and the deploy smoke test. Reveals nothing about customers: only whether the app's own
// dependencies answer.
//   status "healthy"    everything answers
//   status "degraded"   the app works but an optional service (cache, search index, report storage, AI) is failing: still 200
//   status "unhealthy"  a required dependency (database, schema) is failing: 503
// The public check never calls the AI model: it would cost money on every ping, and anyone could trigger it. AI is reported as
// "configured" or "missing". A real model call is available to the scheduler only: GET /api/health?deep=1 with the X-Cron-Secret header.
// Dependency probes only READ, each has a timeout, and the result is reused for a few seconds so a burst of requests costs one probe.

const PROBE_MS = 2000;
const REUSE_MS = 15000;
const memo = new WeakMap(); // per environment: { at, required, checks } from the last live probes

/** 'ok' if `fn` finishes in time, otherwise 'fail'. The reason is never exposed. */
async function probe(fn, ms) {
    let timer;
    try {
        await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), ms); })]);
        return 'ok';
    } catch {
        return 'fail';
    } finally { clearTimeout(timer); }
}

/** The live probes (the part worth reusing): the database, the schema, and the optional storage services. */
async function probes(env) {
    const ms = Number(env.HEALTH_PROBE_MS) || PROBE_MS;
    const checks = {};
    let required = true;

    try {
        const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM orgs').first();
        checks.database = r ? 'ok' : 'fail';
        if (!r) required = false;
    } catch {
        checks.database = 'fail';
        required = false;
    }
    // Schema is ready only if the newest tables and columns exist. A deploy that skipped migrations shows up here rather than as failed sign-ins.
    try {
        await env.DB.prepare('SELECT plan FROM orgs LIMIT 1').first();
        await env.DB.prepare('SELECT totp_enabled_at, platform_admin FROM users LIMIT 1').first();
        await env.DB.prepare('SELECT 1 FROM claim_checks LIMIT 1').first();
        await env.DB.prepare('SELECT archived_at, restricted, logo_key FROM clients LIMIT 1').first();
        await env.DB.prepare('SELECT 1 FROM client_access LIMIT 1').first();
        await env.DB.prepare('SELECT user_agent FROM audit_log LIMIT 1').first();
        await env.DB.prepare('SELECT 1 FROM failed_jobs LIMIT 1').first();
        await env.DB.prepare('SELECT org_id FROM vision_analyses LIMIT 1').first();
        checks.schema = 'ok';
    } catch {
        checks.schema = 'behind';
        required = false;
    }

    // Optional services: 'missing' when not bound, otherwise a live read.
    checks.search = env.VECTORIZE ? await probe(() => env.VECTORIZE.describe(), ms) : 'missing';
    checks.storage = env.REPORTS ? await probe(() => env.REPORTS.head('health_check'), ms) : 'missing'; // a missing object is fine: only an error is a failure
    checks.cache = env.CACHE ? await probe(() => env.CACHE.get('health_check'), ms) : 'missing';
    return { required, checks };
}

export async function onRequestGet({ request, env }) {
    const deep = new URL(request.url).searchParams.get('deep') === '1' && (await cronAuthorized(request, env));
    let live = memo.get(env);
    if (!live || Date.now() - live.at >= REUSE_MS) {
        live = { at: Date.now(), ...(await probes(env)) };
        memo.set(env, live);
    }
    // Configuration is read fresh every time; only the probes above are reused.
    const checks = { ...live.checks };
    checks.ai = !env.AI ? 'missing' : deep
        ? await probe(() => runAIDetailed(env, MODEL_MAP['text.sentiment'], { text: 'ok' }, 0, { task: 'health' }), Math.max(Number(env.HEALTH_PROBE_MS) || 0, 8000))
        : 'configured';
    checks.mfa = mfaConfigured(env) ? 'configured' : 'missing';

    const status = !live.required ? 'unhealthy' : Object.values(checks).includes('fail') ? 'degraded' : 'healthy';
    // Key order is part of what the /status page shows.
    const ordered = Object.fromEntries(['database', 'schema', 'ai', 'search', 'storage', 'cache', 'mfa'].map((k) => [k, checks[k]]));
    return json({ ok: live.required, status, checks: ordered, time: new Date().toISOString() }, live.required ? 200 : 503, { 'Cache-Control': 'no-store' });
}
