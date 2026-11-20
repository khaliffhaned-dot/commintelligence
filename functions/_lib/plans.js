// Plans, monthly quotas and usage metering. Limits are per organisation per calendar month (UTC).
// A limit of Infinity means unmetered. Prices are deliberately not here: they belong to the billing provider.
import { json } from './intel.js';

export const METRICS = {
    claim_check: 'Claim checks',
    ai_request: 'AI generations',
    detect: 'Image authenticity checks',
    client_detect: 'Client website checks',
    draft: 'Campaign drafts',
    audio_clip: 'Audio clips',
    voice: 'Voice typing',
};

// `limits` are monthly. `maxClients` is a standing cap on how many clients an organisation can hold (a downgrade never deletes any;
// it only stops adding more).
export const PLANS = {
    free:     { name: 'Free',     maxClients: 3,   limits: { claim_check: 10,       ai_request: 50,       detect: 5,        client_detect: 5, draft: 15, audio_clip: 3, voice: 30 } },
    trial:    { name: 'Trial',    maxClients: 10,  limits: { claim_check: 50,       ai_request: 300,      detect: 30,       client_detect: 30, draft: 60, audio_clip: 15, voice: 100 } },
    pro:      { name: 'Pro',      maxClients: 25,  limits: { claim_check: 300,      ai_request: 2000,     detect: 150,      client_detect: 200, draft: 500, audio_clip: 150, voice: 1000 } },
    business: { name: 'Business', maxClients: 100, limits: { claim_check: Infinity, ai_request: Infinity, detect: Infinity, client_detect: Infinity, draft: Infinity, audio_clip: Infinity, voice: Infinity } },
};

/** How many clients this organisation's plan allows. */
export const clientLimit = (org) => PLANS[effectivePlan(org)].maxClients;

/** The plan whose limits apply: an organisation on a time-limited trial gets the trial limits, otherwise its own plan. */
export function effectivePlan(org) {
    if (org && org.trialEndsAt) return 'trial';
    return org && PLANS[org.plan] ? org.plan : 'free';
}

export const currentPeriod = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);

export const limitFor = (planKey, metric) => (PLANS[planKey] || PLANS.free).limits[metric] ?? 0;

/**
 * Uses one unit of a metered feature. Atomic: the row only increments while it is below the limit, so concurrent requests cannot
 * overshoot. Returns { ok, used, limit, plan }. Unmetered plans are allowed without touching the database.
 */
export async function consume(env, auth, metric) {
    const org = auth && auth.org;
    if (!org) return { ok: false, used: 0, limit: 0, plan: 'free' };
    const plan = effectivePlan(org);
    const limit = limitFor(plan, metric);
    if (limit === Infinity) return { ok: true, used: null, limit, plan };
    if (limit <= 0) return { ok: false, used: 0, limit, plan };
    const period = currentPeriod();
    const r = await env.DB.prepare(
        'INSERT INTO usage (org_id, metric, period, n) VALUES (?,?,?,1) ON CONFLICT(org_id, metric, period) DO UPDATE SET n = n + 1 WHERE n < ?',
    ).bind(org.id, metric, period, limit).run();
    const ok = !!(r && r.meta && r.meta.changes > 0);
    const row = await env.DB.prepare('SELECT n FROM usage WHERE org_id = ? AND metric = ? AND period = ?').bind(org.id, metric, period).first();
    return { ok, used: row ? row.n : 0, limit, plan };
}

/** The response sent when a plan's monthly limit is reached. */
export function limitResponse(result, metric) {
    const label = METRICS[metric] || metric;
    return json({
        error: `Your ${PLANS[result.plan].name} plan includes ${result.limit} ${label.toLowerCase()} per month, and this month's allowance is used up. Upgrade your plan or wait until next month.`,
        code: 'plan_limit', metric, plan: result.plan, limit: result.limit, used: result.used,
    }, 402);
}

/** This month's usage for one organisation, shaped for the plan screen. */
export async function usageSummary(env, org) {
    const plan = effectivePlan(org);
    const period = currentPeriod();
    const { results } = await env.DB.prepare('SELECT metric, n FROM usage WHERE org_id = ? AND period = ?').bind(org.id, period).all();
    const used = Object.fromEntries(results.map((r) => [r.metric, r.n]));
    const clients = (await env.DB.prepare('SELECT COUNT(*) AS n FROM clients WHERE org_id = ?').bind(org.id).first()).n;
    return {
        plan, planName: PLANS[plan].name, period, trialEndsAt: org.trialEndsAt ?? null,
        clients: { used: clients, limit: PLANS[plan].maxClients },
        metrics: Object.keys(METRICS).map((m) => {
            const limit = limitFor(plan, m);
            return { metric: m, label: METRICS[m], used: used[m] || 0, limit: limit === Infinity ? null : limit };
        }),
    };
}
