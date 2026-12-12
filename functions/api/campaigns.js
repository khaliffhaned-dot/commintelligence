import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { canAccessClientId } from '../_lib/clientaccess.js';
import { CAMPAIGN_STATUSES, LIMITS, body, clip, day, now } from '../_lib/workflow.js';

// Campaign folders: a place for a piece of work, with its tasks, notes and approvals.
// GET    /api/campaigns?q=&status=&clientId=  -> { campaigns: [...with open task and pending approval counts] }
// GET    /api/campaigns?format=csv[&q=&status=&clientId=] -> the same filtered list as a CSV file (audited)
// POST   /api/campaigns              { name, description?, clientId?, status?, startsOn?, endsOn?, goal?, channels?, budgetSen?, impressions?, clicks?, conversions? }
// PATCH  /api/campaigns?id=...       same fields, any of them
// DELETE /api/campaigns?id=...       owner only; its tasks, notes and approvals go with it
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const qs = new URL(request.url).searchParams;
    const q = String(qs.get('q') || '').trim().slice(0, 120);
    const status = String(qs.get('status') || '');
    const clientId = String(qs.get('clientId') || '');
    const where = ['c.org_id = ?']; const binds = [orgId];
    if (q) { const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%'; where.push("(c.name LIKE ? ESCAPE '\\' OR IFNULL(c.description, '') LIKE ? ESCAPE '\\' OR IFNULL(cl.name, '') LIKE ? ESCAPE '\\')"); binds.push(like, like, like); }
    if (status && CAMPAIGN_STATUSES.includes(status)) { where.push('c.status = ?'); binds.push(status); }
    if (clientId) { where.push('c.client_id = ?'); binds.push(clientId); }
    const { results } = await env.DB.prepare(
        `SELECT c.id, c.name, c.description, c.status, c.client_id AS clientId, cl.name AS clientName, c.starts_on AS startsOn, c.ends_on AS endsOn, c.goal, c.channels, c.budget_sen AS budgetSen, c.impressions, c.clicks, c.conversions,
                c.created_at AS createdAt, c.updated_at AS updatedAt,
                (SELECT COUNT(*) FROM tasks t WHERE t.org_id = c.org_id AND t.campaign_id = c.id AND t.status <> 'done') AS openTasks,
                (SELECT COUNT(*) FROM approvals a WHERE a.org_id = c.org_id AND a.campaign_id = c.id AND a.status = 'pending') AS pendingApprovals
         FROM campaigns c LEFT JOIN clients cl ON cl.id = c.client_id AND cl.org_id = c.org_id
         WHERE ${where.join(' AND ')} ORDER BY CASE c.status WHEN 'active' THEN 0 WHEN 'planning' THEN 1 ELSE 2 END, c.updated_at DESC LIMIT ?`,
    ).bind(...binds, LIMITS.campaigns).all();
    if (qs.get('format') === 'csv') {
        // The clients pattern: a BOM for spreadsheets, every text cell neutralised against formula injection, and the download audited.
        const cell = (v) => {
            let s = String(v ?? '');
            if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
            return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        };
        const head = ['name', 'client', 'status', 'goal', 'channels', 'budget_ringgit', 'starts_on', 'ends_on', 'people_reached', 'clicks', 'conversions', 'open_tasks', 'approvals_waiting', 'description'];
        const lines = [head.join(',')].concat(results.map((r) => [r.name, r.clientName || '', r.status, r.goal || '', r.channels || '', r.budgetSen === null || r.budgetSen === undefined ? '' : r.budgetSen / 100, r.startsOn || '', r.endsOn || '', r.impressions ?? '', r.clicks ?? '', r.conversions ?? '', r.openTasks ?? 0, r.pendingApprovals ?? 0, r.description || ''].map(cell).join(',')));
        await auditAs(env, data, request, 'campaign.export', null, `${results.length} campaigns`);
        return new Response('﻿' + lines.join('\r\n') + '\r\n', { headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="campaigns-${new Date().toISOString().slice(0, 10)}.csv"`,
            'Cache-Control': 'no-store',
        } });
    }
    return json({ campaigns: results }, 200, { 'Cache-Control': 'no-store' });
}

async function fields(env, data, b, current = {}) {
    const name = b.name !== undefined ? clip(b.name, LIMITS.name) : current.name;
    if (!name) return { error: 'Give the campaign a name.' };
    const status = b.status !== undefined ? b.status : current.status || 'active';
    if (!CAMPAIGN_STATUSES.includes(status)) return { error: 'Status must be planning, active or closed.' };
    const startsOn = b.startsOn !== undefined ? day(b.startsOn) : current.starts_on || null;
    const endsOn = b.endsOn !== undefined ? day(b.endsOn) : current.ends_on || null;
    if (startsOn && endsOn && endsOn < startsOn) return { error: 'The end date is before the start date.' };
    let clientId = current.client_id || null;
    if (b.clientId !== undefined) {
        if (b.clientId && !(await canAccessClientId(env, data.auth, b.clientId))) return { error: 'Client not found.', status: 404 };
        clientId = b.clientId || null;
    }
    const description = b.description !== undefined ? clip(b.description, LIMITS.text) : current.description || null;
    const goal = b.goal !== undefined ? clip(b.goal, 500) : current.goal || null;
    const channels = b.channels !== undefined ? clip(b.channels, 300) : current.channels || null;
    const num = (key, cur) => {
        const raw = b[key] !== undefined ? b[key] : cur;
        if (raw === null || raw === undefined || raw === '') return { v: null };
        const v = Number(raw);
        if (!Number.isFinite(v) || v < 0 || v > 1000000000000) return { error: 'Enter 0 or a bigger whole number.' };
        return { v: Math.floor(v) };
    };
    const budget = num('budgetSen', current.budget_sen); if (budget.error) return { error: 'Budget: ' + budget.error };
    const impr = num('impressions', current.impressions); if (impr.error) return { error: 'People reached: ' + impr.error };
    const clk = num('clicks', current.clicks); if (clk.error) return { error: 'Clicks: ' + clk.error };
    const conv = num('conversions', current.conversions); if (conv.error) return { error: 'Conversions: ' + conv.error };
    if (impr.v !== null && clk.v !== null && clk.v > impr.v) return { error: 'Clicks cannot be more than people reached. Lower the clicks, or raise people reached.' };
    if (conv.v !== null && clk.v !== null && conv.v > clk.v) return { error: 'Conversions cannot be more than clicks. Lower the conversions, or raise clicks.' };
    return { v: { name, status, startsOn, endsOn, clientId, description: description || null, goal: goal || null, channels: channels || null, budgetSen: budget.v, impressions: impr.v, clicks: clk.v, conversions: conv.v } };
}

export async function onRequestPost({ request, env, data }) {
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    const f = await fields(env, data, b); if (f.error) return json({ error: f.error }, f.status || 400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM campaigns WHERE org_id = ?').bind(orgId).first();
    if (n.n >= LIMITS.campaigns) return json({ error: `Up to ${LIMITS.campaigns} campaigns. Delete closed ones first.` }, 409);
    const id = crypto.randomUUID(), t = now(), v = f.v;
    await env.DB.prepare('INSERT INTO campaigns (id, org_id, client_id, name, description, status, starts_on, ends_on, goal, channels, budget_sen, impressions, clicks, conversions, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, v.clientId, v.name, v.description, v.status, v.startsOn, v.endsOn, v.goal, v.channels, v.budgetSen, v.impressions, v.clicks, v.conversions, data.auth.user.id, t, t).run();
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id') || '';
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT * FROM campaigns WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur) return json({ error: 'Campaign not found.' }, 404);
    const f = await fields(env, data, b, cur); if (f.error) return json({ error: f.error }, f.status || 400);
    const v = f.v;
    await env.DB.prepare('UPDATE campaigns SET name = ?, description = ?, status = ?, starts_on = ?, ends_on = ?, goal = ?, channels = ?, budget_sen = ?, impressions = ?, clicks = ?, conversions = ?, client_id = ?, updated_at = ? WHERE id = ? AND org_id = ?')
        .bind(v.name, v.description, v.status, v.startsOn, v.endsOn, v.goal, v.channels, v.budgetSen, v.impressions, v.clicks, v.conversions, v.clientId, now(), id, orgId).run();
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    if (data.auth.role !== 'owner') return json({ error: 'Only an organisation owner can delete a campaign.' }, 403);
    const id = new URL(request.url).searchParams.get('id') || '';
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT name FROM campaigns WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur) return json({ error: 'Campaign not found.' }, 404);
    const taskIds = (await env.DB.prepare('SELECT id FROM tasks WHERE org_id = ? AND campaign_id = ?').bind(orgId, id).all()).results.map((r) => r.id);
    const approvalIds = (await env.DB.prepare('SELECT id FROM approvals WHERE org_id = ? AND campaign_id = ?').bind(orgId, id).all()).results.map((r) => r.id);
    const stmts = [
        env.DB.prepare("DELETE FROM notes WHERE org_id = ? AND entity_type = 'campaign' AND entity_id = ?").bind(orgId, id),
        ...taskIds.map((t) => env.DB.prepare("DELETE FROM notes WHERE org_id = ? AND entity_type = 'task' AND entity_id = ?").bind(orgId, t)),
        env.DB.prepare('DELETE FROM tasks WHERE org_id = ? AND campaign_id = ?').bind(orgId, id),
        ...approvalIds.map((a) => env.DB.prepare('DELETE FROM approval_steps WHERE org_id = ? AND approval_id = ?').bind(orgId, a)),
        env.DB.prepare('DELETE FROM approvals WHERE org_id = ? AND campaign_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM campaigns WHERE id = ? AND org_id = ?').bind(id, orgId),
    ];
    stmts.push(env.DB.prepare('UPDATE report_shares SET revoked_at = ? WHERE org_id = ? AND snapshot_key LIKE ?').bind(now(), orgId, orgId + '/campaign-%'));
    await env.DB.batch(stmts);
    await auditAs(env, data, request, 'campaign.delete', String(cur.name).slice(0, 120), null);
    return json({ ok: true });
}
