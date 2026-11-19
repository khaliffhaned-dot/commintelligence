import { json } from '../../_lib/intel.js';
import { audit } from '../../_lib/audit.js';
import { allowAttempt } from '../../_lib/auth.js';
import { requireSiteAdmin } from '../../_lib/roles.js';
import { ORG_TABLES, deleteOrg, deleteOrgFiles } from '../../_lib/orgdata.js';

// POST /api/admin/erase-tenant { orgId, confirm }     (platform administrator only)
// Erases ONE organisation and everything it owns: its database rows (every table in ORG_TABLES), its people who belong to no other
// organisation, and its files in object storage. This is the operator's right-to-erasure tool; an organisation's own owner has the
// password-confirmed version at DELETE /api/org-data. Both use the same deletion, so they cannot drift apart.
//
// Guards: `confirm` must be the organisation's exact name; you cannot erase the organisation you are signed in to; 5 a day.
// The organisation's own audit rows are deleted with it (they hold people's emails). What stays is ONE system-level record that the
// erasure happened, with counts and no personal data, so there is proof of it.
// Not touched: the shared news archive and its search vectors (public coverage, not any organisation's data). Copies of the organisation in
// backups disappear when those backups expire (30 days); if a backup is ever restored, erase again from the system audit records.
export async function onRequestPost({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    if (!(await allowAttempt(env, `erase:${data.auth.user.id}`, 5, 86400))) return json({ error: 'Erasure limit reached (5 a day).' }, 429);

    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = String((b && b.orgId) || '');
    const org = orgId ? await env.DB.prepare('SELECT id, name FROM orgs WHERE id = ?').bind(orgId).first() : null;
    if (!org) return json({ error: 'No such organisation.' }, 404);
    if (org.id === data.auth.org.id) return json({ error: 'You cannot erase the organisation you are signed in to.' }, 400);
    if (String(b.confirm || '') !== org.name) return json({ error: 'Type the organisation name exactly to confirm. Nothing was erased.' }, 400);

    let rows = 0;
    for (const t of ORG_TABLES) rows += (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t.table} WHERE org_id = ?`).bind(org.id).first()).n;
    const removed = await deleteOrg(env, org.id);
    const files = await deleteOrgFiles(env, org.id);
    await audit(env, {
        orgId: 'system', userId: data.auth.user.id, actor: data.auth.user.email, action: 'org.erased', target: org.id,
        detail: `by platform admin · rows ${rows} · people removed ${removed.users} · files ${files}`, request,
    });
    data._audited = true; // this request has its specific (system-level) entry: the middleware adds no generic one under the admin's own organisation
    return json({
        ok: true, rows, peopleRemoved: removed.users, files,
        notes: [
            'The shared news archive is not an organisation\'s data and was not changed.',
            'Copies in backups are removed when those backups expire (30 days). If a backup is restored, run this again.',
        ],
    });
}
