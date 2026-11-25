// Shared rules for team workflow: campaigns, tasks, notes and approvals (ported from the Veer prototype into PRVAiL's tenant model).
import { json } from './intel.js';

export const CAMPAIGN_STATUSES = ['planning', 'active', 'closed'];
export const TASK_STATUSES = ['todo', 'doing', 'done'];
export const NOTE_TYPES = ['campaign', 'task', 'contact', 'pitch'];
export const DECISIONS = ['approved', 'changes_requested', 'rejected'];
export const LIMITS = { name: 120, title: 200, text: 4000, note: 2000, campaigns: 300, tasks: 3000, approvers: 5 };

export const now = () => Math.floor(Date.now() / 1000);
export const clip = (v, n) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, n);
export const day = (v) => { const s = String(v || '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) ? s : null; };
export const cleanUrl = (v) => { const s = String(v || '').trim(); if (!s) return null; try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href.slice(0, 1000) : undefined; } catch { return undefined; } };

/** Reads the JSON body, or returns a 400 Response. */
export async function body(request) {
    try { return { b: await request.json() }; } catch { return { error: json({ error: 'Body must be JSON.' }, 400) }; }
}

/** True when the user is a member of this organisation (assignees and approvers must be). */
export async function isMember(env, orgId, userId) {
    if (!userId) return false;
    return !!(await env.DB.prepare('SELECT 1 AS ok FROM memberships WHERE org_id = ? AND user_id = ?').bind(orgId, String(userId)).first());
}

/** True when the campaign belongs to this organisation. */
export async function campaignInOrg(env, orgId, campaignId) {
    if (!campaignId) return true;
    return !!(await env.DB.prepare('SELECT 1 AS ok FROM campaigns WHERE id = ? AND org_id = ?').bind(String(campaignId), orgId).first());
}
