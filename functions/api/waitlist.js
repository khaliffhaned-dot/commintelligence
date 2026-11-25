import { json } from '../_lib/intel.js';
import { requireSiteAdmin } from '../_lib/roles.js';

// The early-access list, for the site admin only.
// GET    /api/waitlist          -> the 200 most recent requests
// PATCH  /api/waitlist?id=...   -> mark one as contacted
// DELETE /api/waitlist?id=...   -> remove one (for example when a person asks for their data to be deleted)
export async function onRequestGet({ env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const { results } = await env.DB.prepare('SELECT id, email, role, consent_version AS consentVersion, created_at AS createdAt, contacted_at AS contactedAt FROM waitlist ORDER BY created_at DESC LIMIT 200').all();
    return json({ requests: results });
}

export async function onRequestPatch({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id') || '';
    const r = await env.DB.prepare('UPDATE waitlist SET contacted_at = ? WHERE id = ?').bind(Math.floor(Date.now() / 1000), id).run();
    return r.meta && r.meta.changes === 1 ? json({ ok: true }) : json({ error: 'No such request.' }, 404);
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireSiteAdmin(data);
    if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id') || '';
    const r = await env.DB.prepare('DELETE FROM waitlist WHERE id = ?').bind(id).run();
    return r.meta && r.meta.changes === 1 ? json({ ok: true }) : json({ error: 'No such request.' }, 404);
}
