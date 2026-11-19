import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { requireOwner, ADMIN_EMAIL } from '../_lib/roles.js';

// GET   /api/org            -> the signed-in organisation: id, name, plan, role of the caller
// PATCH /api/org { name }   -> owner only: rename the organisation (2 to 80 characters). Audited.
export async function onRequestGet({ data }) {
    const { org, role } = data.auth;
    return json({ id: org.id, name: org.name, plan: org.plan, trialEndsAt: org.trialEndsAt, role }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPatch({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    if (data.auth.user.email === ADMIN_EMAIL) return json({ error: 'The admin workspace cannot be renamed.' }, 403);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const name = String(b.name ?? '').replace(/\s+/g, ' ').trim();
    if (name.length < 2 || name.length > 80) return json({ error: 'The organisation name must be 2 to 80 characters.' }, 400);
    if (name === data.auth.org.name) return json({ ok: true, unchanged: true });
    await env.DB.prepare('UPDATE orgs SET name = ? WHERE id = ?').bind(name, data.auth.org.id).run();
    await auditAs(env, data, request, 'org.rename', data.auth.org.id, `"${data.auth.org.name}" -> "${name}"`);
    return json({ ok: true, name });
}
