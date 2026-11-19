import { json } from '../_lib/intel.js';
import { audit, auditAs } from '../_lib/audit.js';
import { allowAttempt, verifyPassword, sessionCookie, clientIp } from '../_lib/auth.js';
import { requireOwner, ADMIN_EMAIL } from '../_lib/roles.js';
import { collectOrgData, deleteOrg, deleteOrgFiles } from '../_lib/orgdata.js';

// Data rights for the organisation owner.
//   GET    /api/org-data    -> downloads everything the organisation owns as JSON (secrets and password data are never included)
//   DELETE /api/org-data    -> permanently deletes the organisation and its data. Body: { confirmName, password }
// Both are owner-only, rate-limited and written to the audit log. Deletion also removes people who belong to no other organisation.

export async function onRequestGet({ env, data, request }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const orgId = data.auth.org.id;
    if (!(await allowAttempt(env, `org-export:${orgId}`, 5, 86400))) return json({ error: 'Export limit reached (5 per day). Try again tomorrow.' }, 429);
    const bundle = await collectOrgData(env, orgId);
    await auditAs(env, data, request, 'org.export', orgId, 'data export downloaded');
    const body = JSON.stringify({ exportedAt: new Date().toISOString(), exportedBy: data.auth.user.email, format: 'prvail-org-export-v1', ...bundle }, null, 2);
    return new Response(body, { headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="prvail-export-${orgId.slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.json"`,
        'Cache-Control': 'no-store',
    } });
}

export async function onRequestDelete({ env, data, request }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    const { auth } = data;
    if (auth.user.email === ADMIN_EMAIL) return json({ error: 'The admin workspace cannot be deleted here.' }, 403);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }

    const orgId = auth.org.id;
    if (String(b.confirmName || '').trim() !== auth.org.name) return json({ error: 'Type the organisation name exactly to confirm.' }, 400);
    if (!(await allowAttempt(env, `org-delete:${auth.user.id}`, 5, 3600)) || !(await allowAttempt(env, `org-delete-ip:${clientIp(request)}`, 10, 3600))) {
        return json({ error: 'Too many attempts. Try again later.' }, 429);
    }
    // Re-enter the password: a stolen session alone must not be able to erase an organisation.
    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(auth.user.id).first();
    if (!(await verifyPassword(String(b.password || ''), user, env))) {
        await auditAs(env, data, request, 'org.delete.failed', orgId, 'wrong password');
        return json({ error: 'Incorrect password.' }, 401);
    }

    const result = await deleteOrg(env, orgId);
    const files = await deleteOrgFiles(env, orgId).catch((e) => { console.error('org file cleanup failed', e && e.message); return -1; });
    // The organisation's own audit rows are gone (they held emails). A system-level record keeps proof that the deletion happened, with no personal data.
    await audit(env, { orgId: 'system', action: 'org.deleted', target: orgId, detail: `members removed: ${result.users}, files: ${files}`, request });
    return json({ ok: true, deleted: { users: result.users, files } }, 200, { 'Set-Cookie': sessionCookie('', 0) });
}
