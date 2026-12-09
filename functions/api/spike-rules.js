import { json } from '../_lib/intel.js';
import { clientScope, loadClient } from '../_lib/clientaccess.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { body, clip, now } from '../_lib/workflow.js';
import { cleanRule, countFor, evaluateSpike } from '../_lib/spike.js';

// Spike alert rules: "tell me when stories naming a client in the last N hours reach M times the usual".
// GET    /api/spike-rules                          -> { rules, events } (events: the newest 50 firings, with the rule as it was)
// POST   /api/spike-rules  { clientId, name, windowHours?, multiplier?, minCount?, cooldownHours? }   owner only; add ?dry=1 to test without saving
// PATCH  /api/spike-rules?id=  { active }          owner only
// PATCH  /api/spike-rules?event=  { note }         acknowledge a firing, with a note (anyone who can write)
// DELETE /api/spike-rules?id=                      owner only
const MAX_RULES = 30;

export async function onRequestGet({ env, data }) {
    const sc = clientScope(data.auth, 'r.client_id');
    const rules = (await env.DB.prepare(
        `SELECT r.id, r.client_id AS clientId, c.name AS clientName, r.name, r.window_hours AS windowHours, r.multiplier, r.min_count AS minCount, r.cooldown_hours AS cooldownHours, r.active, r.last_fired_at AS lastFiredAt
         FROM spike_rules r JOIN clients c ON c.id = r.client_id AND c.org_id = r.org_id WHERE r.org_id = ? AND ${sc.clause} ORDER BY r.created_at DESC LIMIT ?`,
    ).bind(data.auth.org.id, ...sc.args, MAX_RULES).all()).results.map((r) => ({ ...r, active: !!r.active }));
    const se = clientScope(data.auth, 'e.client_id');
    const events = (await env.DB.prepare(
        `SELECT e.id, e.rule_id AS ruleId, e.client_name AS clientName, e.story_count AS storyCount, e.baseline, e.rule_snapshot AS ruleSnapshot, e.fired_at AS firedAt, e.acknowledged_at AS acknowledgedAt, e.note
         FROM spike_events e WHERE e.org_id = ? AND ${se.clause} ORDER BY e.fired_at DESC LIMIT 50`,
    ).bind(data.auth.org.id, ...se.args).all()).results.map((e) => ({ ...e, ruleSnapshot: safeParse(e.ruleSnapshot) }));
    return json({ rules, events, note: 'A spike is a statistical rule over stored headlines, not a judgement. Test a rule with the dry run before relying on it.' }, 200, { 'Cache-Control': 'no-store' });
}

const safeParse = (s) => { try { return JSON.parse(s); } catch { return null; } };

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    const client = await loadClient(env, data.auth, b.clientId, { columns: 'id, name, watchlist' });
    if (!client) return json({ error: 'Choose one of your clients.' }, 404);
    const { rule, error: bad } = cleanRule(b); if (bad) return json({ error: bad }, 400);
    const name = clip(b.name, 120) || `${client.name}: spike`;

    if (new URL(request.url).searchParams.get('dry')) {
        const t = now();
        const current = await countFor(env, client, rule, t);
        const verdict = evaluateSpike(rule, { count: current.count, prior: current.prior, now: t });
        // Replay the rule over the past week, every six hours, to see how often it would have fired.
        const steps = 28; let fires = 0; const hits = [];
        for (let i = 1; i <= steps; i++) {
            const at = t - i * 6 * 3600, c = await countFor(env, client, rule, at);
            if (evaluateSpike(rule, { count: c.count, prior: c.prior, now: at }).wouldFire) { fires++; if (hits.length < 5) hits.push({ at, count: c.count }); }
        }
        return json({ dryRun: true, rule, terms: current.terms, now: verdict, lastSevenDays: { checked: steps, wouldHaveFired: fires, examples: hits }, note: 'Nothing was saved or sent. Counts come from stored headlines.' });
    }

    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM spike_rules WHERE org_id = ?').bind(orgId).first();
    if (n.n >= MAX_RULES) return json({ error: `At most ${MAX_RULES} rules.` }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO spike_rules (id, org_id, client_id, name, window_hours, multiplier, min_count, cooldown_hours, active, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,1,?,?)')
        .bind(id, orgId, client.id, name, rule.windowHours, rule.multiplier, rule.minCount, rule.cooldownHours, data.auth.user.id, now()).run();
    await auditAs(env, data, request, 'spike_rule.create', id, JSON.stringify({ name, ...rule }).slice(0, 300));
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const q = new URL(request.url).searchParams, orgId = data.auth.org.id;
    const { b, error } = await body(request); if (error) return error;
    if (q.get('event')) {
        const note = clip(b.note, 500);
        if (!note) return json({ error: 'Write a note on what you did.' }, 400);
        const r = await env.DB.prepare('UPDATE spike_events SET acknowledged_at = ?, acknowledged_by = ?, note = ? WHERE id = ? AND org_id = ? AND acknowledged_at IS NULL').bind(now(), data.auth.user.id, note, q.get('event'), orgId).run();
        if (!r.meta.changes) return json({ error: 'Not found, or already acknowledged.' }, 404);
        await auditAs(env, data, request, 'spike_event.acknowledge', q.get('event'), note.slice(0, 200));
        return json({ ok: true });
    }
    const denied = requireOwner(data); if (denied) return denied;
    const r = await env.DB.prepare('UPDATE spike_rules SET active = ? WHERE id = ? AND org_id = ?').bind(b.active ? 1 : 0, q.get('id') || '', orgId).run();
    if (!r.meta.changes) return json({ error: 'Rule not found.' }, 404);
    await auditAs(env, data, request, 'spike_rule.update', q.get('id'), b.active ? 'switched on' : 'switched off');
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id') || '';
    const r = await env.DB.prepare('DELETE FROM spike_rules WHERE id = ? AND org_id = ?').bind(id, data.auth.org.id).run();
    if (!r.meta.changes) return json({ error: 'Rule not found.' }, 404);
    await auditAs(env, data, request, 'spike_rule.delete', id, null);
    return json({ ok: true });
}
