// Spike alert rules: a rule fires when the stories naming a client in the last window reach a multiple of the usual for that window.
// "Usual" is the average window over the 7 days before (a quiet client gets a floor of 1, so one story is not a spike). Thresholds here are
// statistical defaults, not validated against Malaysian crisis patterns: use the dry run to see what a rule would have done before relying on it.
import { containsAny } from './sqltext.js';
import { parseStored } from './watchlist.js';

export const DEFAULT_RULE = { windowHours: 6, multiplier: 3, minCount: 5, cooldownHours: 6 };
export const LIMITS = { windowHours: [1, 48], multiplier: [1.5, 20], minCount: [2, 500], cooldownHours: [1, 72] };
const BASELINE_DAYS = 7;

/** A rule from user input, with every number kept in range. Returns { rule } or { error }. */
export function cleanRule(input) {
    const rule = {};
    for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
        const v = Number(input && input[k] !== undefined ? input[k] : DEFAULT_RULE[k]);
        if (!Number.isFinite(v) || v < lo || v > hi) return { error: `${k} must be between ${lo} and ${hi}.` };
        rule[k] = k === 'multiplier' ? Math.round(v * 10) / 10 : Math.round(v);
    }
    return { rule };
}

/** Pure decision: does this window's count fire the rule? `prior` is the number of stories in the BASELINE_DAYS before the window. */
export function evaluateSpike(rule, { count, prior, lastFiredAt = null, now }) {
    const windows = (BASELINE_DAYS * 24) / rule.windowHours;
    const baseline = Math.max(prior / windows, 1);
    const cooling = lastFiredAt && now - lastFiredAt < rule.cooldownHours * 3600;
    const hit = count >= rule.minCount && count >= rule.multiplier * baseline;
    return { fire: !!hit && !cooling, wouldFire: !!hit, cooling: !!cooling, count, baseline: Math.round(baseline * 100) / 100, threshold: Math.max(rule.minCount, Math.ceil(rule.multiplier * baseline)) };
}

/** The terms to count for a client: its name and watchlist terms. */
export function termsFor(client) {
    const wl = parseStored(client.watchlist);
    return [...new Set([client.name, ...((wl && wl.include) || [])].map((t) => String(t || '').trim()).filter((t) => t.length >= 3))].slice(0, 10);
}

/** Counts the stories naming the client in the window and in the baseline period before it. */
export async function countFor(env, client, rule, now) {
    const terms = termsFor(client);
    if (!terms.length) return { count: 0, prior: 0, terms };
    const t = containsAny('title', terms);
    const from = now - rule.windowHours * 3600, prevFrom = from - BASELINE_DAYS * 86400;
    const row = await env.DB.prepare(
        `SELECT SUM(CASE WHEN published_at >= ? THEN 1 ELSE 0 END) AS n, SUM(CASE WHEN published_at >= ? AND published_at < ? THEN 1 ELSE 0 END) AS p
         FROM items WHERE published_at >= ? AND ${t.clause}`,
    ).bind(from, prevFrom, from, prevFrom, ...t.args).first();
    return { count: row?.n || 0, prior: row?.p || 0, terms };
}

/** Checks every active rule (called every few minutes by the cron Worker). Returns how many fired. */
export async function runSpikes(env, now = Math.floor(Date.now() / 1000)) {
    const { results: rules } = await env.DB.prepare(
        `SELECT r.*, c.name AS client_name, c.watchlist FROM spike_rules r JOIN clients c ON c.id = r.client_id AND c.org_id = r.org_id
         WHERE r.active = 1 AND c.archived_at IS NULL LIMIT 500`).all();
    let fired = 0;
    for (const r of rules) {
        const rule = { windowHours: r.window_hours, multiplier: r.multiplier, minCount: r.min_count, cooldownHours: r.cooldown_hours };
        const c = await countFor(env, { name: r.client_name, watchlist: r.watchlist }, rule, now);
        const v = evaluateSpike(rule, { count: c.count, prior: c.prior, lastFiredAt: r.last_fired_at, now });
        if (!v.fire) continue;
        await env.DB.batch([
            env.DB.prepare('INSERT INTO spike_events (id, org_id, rule_id, client_id, client_name, story_count, baseline, rule_snapshot, fired_at) VALUES (?,?,?,?,?,?,?,?,?)')
                .bind(crypto.randomUUID(), r.org_id, r.id, r.client_id, r.client_name, v.count, v.baseline, JSON.stringify({ name: r.name, ...rule }), now),
            env.DB.prepare('UPDATE spike_rules SET last_fired_at = ? WHERE id = ? AND org_id = ?').bind(now, r.id, r.org_id),
        ]);
        fired++;
    }
    return { checked: rules.length, fired };
}
