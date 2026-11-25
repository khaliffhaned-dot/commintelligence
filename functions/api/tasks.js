import { json } from '../_lib/intel.js';
import { LIMITS, TASK_STATUSES, body, campaignInOrg, cleanUrl, clip, day, isMember, now } from '../_lib/workflow.js';

// Tasks, inside a campaign or on their own, assigned to a member of the organisation.
// GET    /api/tasks[?campaignId=...|?mine=1]  -> { tasks }
// POST   /api/tasks          { title, campaignId?, description?, assigneeId?, dueOn?, linkUrl? }
// PATCH  /api/tasks?id=...   { title?, description?, assigneeId?, dueOn?, status?, linkUrl? }
// DELETE /api/tasks?id=...   the author or an owner
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id, q = new URL(request.url).searchParams;
    const where = ['t.org_id = ?'], args = [orgId];
    if (q.get('campaignId')) { where.push('t.campaign_id = ?'); args.push(q.get('campaignId')); }
    if (q.get('mine')) { where.push('t.assignee_id = ?'); args.push(data.auth.user.id); }
    const { results } = await env.DB.prepare(
        `SELECT t.id, t.campaign_id AS campaignId, c.name AS campaignName, t.title, t.description, t.assignee_id AS assigneeId, u.name AS assigneeName,
                t.due_on AS dueOn, t.status, t.link_url AS linkUrl, t.created_at AS createdAt, t.completed_at AS completedAt
         FROM tasks t LEFT JOIN campaigns c ON c.id = t.campaign_id AND c.org_id = t.org_id LEFT JOIN users u ON u.id = t.assignee_id
         WHERE ${where.join(' AND ')} ORDER BY CASE t.status WHEN 'doing' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END, COALESCE(t.due_on, '9999') ASC, t.created_at DESC LIMIT 500`,
    ).bind(...args).all();
    return json({ tasks: results }, 200, { 'Cache-Control': 'no-store' });
}

async function check(env, orgId, b) {
    if (b.campaignId && !(await campaignInOrg(env, orgId, b.campaignId))) return 'Campaign not found.';
    if (b.assigneeId && !(await isMember(env, orgId, b.assigneeId))) return 'The assignee must be a member of your organisation.';
    if (b.status !== undefined && !TASK_STATUSES.includes(b.status)) return 'Status must be todo, doing or done.';
    if (b.linkUrl !== undefined && cleanUrl(b.linkUrl) === undefined) return 'The link must be a web address (https://...).';
    if (b.dueOn && !day(b.dueOn)) return 'The due date must be a date (YYYY-MM-DD).';
    return null;
}

export async function onRequestPost({ request, env, data }) {
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    const title = clip(b.title, LIMITS.title);
    if (!title) return json({ error: 'Give the task a title.' }, 400);
    const bad = await check(env, orgId, b); if (bad) return json({ error: bad }, 400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM tasks WHERE org_id = ?').bind(orgId).first();
    if (n.n >= LIMITS.tasks) return json({ error: `Up to ${LIMITS.tasks} tasks. Delete finished ones first.` }, 409);
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO tasks (id, org_id, campaign_id, title, description, assignee_id, due_on, status, link_url, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, b.campaignId || null, title, clip(b.description, LIMITS.text) || null, b.assigneeId || null, day(b.dueOn), 'todo', cleanUrl(b.linkUrl) || null, data.auth.user.id, now()).run();
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id') || '';
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    const t = await env.DB.prepare('SELECT * FROM tasks WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!t) return json({ error: 'Task not found.' }, 404);
    const bad = await check(env, orgId, b); if (bad) return json({ error: bad }, 400);
    const title = b.title !== undefined ? clip(b.title, LIMITS.title) : t.title;
    if (!title) return json({ error: 'A task needs a title.' }, 400);
    const status = b.status !== undefined ? b.status : t.status;
    const completedAt = status === 'done' ? (t.completed_at || now()) : null;
    await env.DB.prepare('UPDATE tasks SET title = ?, description = ?, assignee_id = ?, due_on = ?, status = ?, link_url = ?, completed_at = ? WHERE id = ? AND org_id = ?')
        .bind(title, b.description !== undefined ? clip(b.description, LIMITS.text) || null : t.description, b.assigneeId !== undefined ? b.assigneeId || null : t.assignee_id,
            b.dueOn !== undefined ? day(b.dueOn) : t.due_on, status, b.linkUrl !== undefined ? cleanUrl(b.linkUrl) || null : t.link_url, completedAt, id, orgId).run();
    return json({ ok: true });
}

export async function onRequestDelete({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id') || '';
    const orgId = data.auth.org.id;
    const t = await env.DB.prepare('SELECT created_by FROM tasks WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!t) return json({ error: 'Task not found.' }, 404);
    if (data.auth.role !== 'owner' && t.created_by !== data.auth.user.id) return json({ error: 'Only the person who made the task, or an owner, can delete it.' }, 403);
    await env.DB.batch([
        env.DB.prepare("DELETE FROM notes WHERE org_id = ? AND entity_type = 'task' AND entity_id = ?").bind(orgId, id),
        env.DB.prepare('DELETE FROM tasks WHERE id = ? AND org_id = ?').bind(id, orgId),
    ]);
    return json({ ok: true });
}
