import { json } from '../_lib/intel.js';
import { mfaConfigured } from '../_lib/totp.js';

// GET /api/health  (public, no session)
// For uptime monitors and the deploy smoke test. Reveals nothing about customers: only whether the app's own dependencies answer.
// 200 = healthy, 503 = a required dependency is failing. Optional ones (AI, search index, storage) are reported but do not fail the check.
export async function onRequestGet({ env }) {
    const checks = {};
    let ok = true;
    try {
        const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM orgs').first();
        checks.database = r ? 'ok' : 'fail';
        if (!r) ok = false;
    } catch (e) {
        checks.database = 'fail';
        ok = false;
    }
    // Schema is ready only if the newest tables exist. A deploy that skipped migrations shows up here rather than as failed sign-ins.
    try {
        await env.DB.prepare('SELECT plan FROM orgs LIMIT 1').first();
        await env.DB.prepare('SELECT totp_enabled_at, platform_admin FROM users LIMIT 1').first();
        await env.DB.prepare('SELECT 1 FROM claim_checks LIMIT 1').first();
        await env.DB.prepare('SELECT archived_at, restricted, logo_key FROM clients LIMIT 1').first();
        await env.DB.prepare('SELECT 1 FROM client_access LIMIT 1').first();
        checks.schema = 'ok';
    } catch {
        checks.schema = 'behind';
        ok = false;
    }
    checks.ai = env.AI ? 'configured' : 'missing';
    checks.search = env.VECTORIZE ? 'configured' : 'missing';
    checks.storage = env.REPORTS ? 'configured' : 'missing';
    checks.mfa = mfaConfigured(env) ? 'configured' : 'missing';
    return json({ ok, checks, time: new Date().toISOString() }, ok ? 200 : 503, { 'Cache-Control': 'no-store' });
}
