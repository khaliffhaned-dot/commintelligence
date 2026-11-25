import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { DECISIONS, LIMITS, body, campaignInOrg, clip, isMember, now } from '../_lib/workflow.js';

// Step-by-step approvals: a request goes to up to five named members in order. Only the person whose step is current can decide,
// not even an owner on their behalf. "Changes requested" and "rejected" need a comment and close the request.
// GET   /api/approvals[?campaignId=...]           -> { approvals: [...with steps, awaitingUserId, canDecide] }
// POST  /api/approvals                            { title, body?, campaignId?, approverIds: [..] }
// PATCH /api/approvals?id=...                     { decision: approved|changes_requested|rejected, comment? }   or   { cancel: true } (requester or owner)
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id, campaignId = new URL(request.url).searchParams.get('campaignId');
    const { results } = await env.DB.prepare(
        `SELECT a.id, a.campaign_id AS campaignId, c.name AS campaignName, a.title, a.body, a.status, a.requested_by AS requestedBy, u.name AS requestedByName,
                a.created_at AS createdAt, a.closed_at AS closedAt
         FROM approvals a LEFT JOIN campaigns c ON c.id = a.campaign_id AND c.org_id = a.org_id LEFT JOIN users u ON u.id = a.requested_by
         WHERE a.org_id = ?${campaignId ? ' AND a.campaign_id = ?' : ''} ORDER BY CASE a.status WHEN 'pending' THEN 0 ELSE 1 END, a.created_at DESC LIMIT 200`,
    ).bind(...(campaignId ? [orgId, campaignId] : [orgId])).all();
    const me = data.auth.user.id, out = [];
    for (const a of results) {
        const { results: steps } = await env.DB.prepare(
            `SELECT s.step_order AS stepOrder, s.approver_id AS approverId, u.name AS approverName, s.status, s.comment, s.decided_at AS decidedAt
             FROM approval_steps s LEFT JOIN users u ON u.id = s.approver_id WHERE s.org_id = ? AND s.approval_id = ? ORDER BY s.step_order`,
        ).bind(orgId, a.id).all();
        const current = a.status === 'pending' ? steps.find((s) => s.status === 'pending') : null;
        out.push({ ...a, steps, awaitingUserId: current ? current.approverId : null, canDecide: !!current && current.approverId === me });
    }
    return json({ approvals: out }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    const title = clip(b.title, LIMITS.title);
    if (!title) return json({ error: 'Say what needs approving.' }, 400);
    const approvers = Array.isArray(b.approverIds) ? [...new Set(b.approverIds.map(String))] : [];
    if (!approvers.length) return json({ error: 'Choose at least one approver.' }, 400);
    if (approvers.length > LIMITS.approvers) return json({ error: `Up to ${LIMITS.approvers} approvers.` }, 400);
    for (const u of approvers) if (!(await isMember(env, orgId, u))) return json({ error: 'Every approver must be a member of your organisation.' }, 400);
    if (b.campaignId && !(await campaignInOrg(env, orgId, b.campaignId))) return json({ error: 'Campaign not found.' }, 404);
    const id = crypto.randomUUID(), t = now();
    await env.DB.batch([
        env.DB.prepare('INSERT INTO approvals (id, org_id, campaign_id, title, body, status, requested_by, created_at) VALUES (?,?,?,?,?,?,?,?)')
            .bind(id, orgId, b.campaignId || null, title, clip(b.body, LIMITS.text) || null, 'pending', data.auth.user.id, t),
        ...approvers.map((u, i) => env.DB.prepare('INSERT INTO approval_steps (id, org_id, approval_id, step_order, approver_id) VALUES (?,?,?,?,?)').bind(crypto.randomUUID(), orgId, id, i + 1, u)),
    ]);
    await auditAs(env, data, request, 'approval.requested', title.slice(0, 120), `${approvers.length} approver${approvers.length === 1 ? '' : 's'}`);
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id') || '';
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id, me = data.auth.user.id;
    const a = await env.DB.prepare('SELECT * FROM approvals WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!a) return json({ error: 'Approval not found.' }, 404);
    if (a.status !== 'pending') return json({ error: `This request is already ${a.status.replace('_', ' ')}.` }, 409);
    const t = now();
    if (b.cancel === true) {
        if (a.requested_by !== me && data.auth.role !== 'owner') return json({ error: 'Only the person who asked, or an owner, can cancel it.' }, 403);
        await env.DB.prepare("UPDATE approvals SET status = 'cancelled', closed_at = ? WHERE id = ? AND org_id = ?").bind(t, id, orgId).run();
        await auditAs(env, data, request, 'approval.cancelled', String(a.title).slice(0, 120), null);
        return json({ ok: true, status: 'cancelled' });
    }
    if (!DECISIONS.includes(b.decision)) return json({ error: 'Decision must be approved, changes_requested or rejected.' }, 400);
    const comment = clip(b.comment, LIMITS.note);
    if (b.decision !== 'approved' && !comment) return json({ error: 'Add a comment saying what needs to change.' }, 400);
    const { results: steps } = await env.DB.prepare('SELECT id, step_order, approver_id, status FROM approval_steps WHERE org_id = ? AND approval_id = ? ORDER BY step_order').bind(orgId, id).all();
    const cur = steps.find((s) => s.status === 'pending');
    if (!cur) return json({ error: 'Nothing is waiting for a decision.' }, 409);
    if (cur.approver_id !== me) return json({ error: 'This step is waiting on a different approver.' }, 403);
    const last = cur.step_order === steps[steps.length - 1].step_order;
    const final = b.decision === 'approved' ? (last ? 'approved' : 'pending') : b.decision;
    await env.DB.batch([
        env.DB.prepare('UPDATE approval_steps SET status = ?, comment = ?, decided_at = ? WHERE id = ? AND org_id = ?').bind(b.decision, comment || null, t, cur.id, orgId),
        env.DB.prepare('UPDATE approvals SET status = ?, closed_at = ? WHERE id = ? AND org_id = ?').bind(final, final === 'pending' ? null : t, id, orgId),
    ]);
    await auditAs(env, data, request, `approval.${b.decision}`, String(a.title).slice(0, 120), `step ${cur.step_order}${comment ? ': ' + comment.slice(0, 200) : ''}`);
    return json({ ok: true, status: final });
}
