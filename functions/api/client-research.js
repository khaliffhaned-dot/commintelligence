import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { loadClient } from '../_lib/clientaccess.js';
import { research } from '../_lib/client-research.js';

// POST /api/client-research { clientId } -> deep online research on a client (a company, person, political party, NGO or anything with a web address).
// It reads the client's own website, an encyclopedia entry and recent public headlines, and the AI writes a profile from ONLY that material,
// with the links it read. Stored per client and replaced when run again. It is an AI estimate for a person to check, and it saves nothing else.
// GET  /api/client-research?clientId=... -> the stored profile, or { research: null }.
export async function onRequestGet({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('clientId');
    const c = await loadClient(env, data.auth, id);
    if (!c) return json({ error: 'Client not found.' }, 404);
    const row = await env.DB.prepare('SELECT result, model, created_at AS createdAt FROM client_research WHERE client_id = ? AND org_id = ?').bind(c.id, data.auth.org.id).first();
    if (!row) return json({ research: null }, 200, { 'Cache-Control': 'no-store' });
    let result = null; try { result = JSON.parse(row.result); } catch { /* none */ }
    return json({ research: result, model: row.model, createdAt: row.createdAt }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    if (!env.AI || !env.DB) return json({ error: 'Research is not available right now.' }, 503);
    let b; try { b = await request.json(); } catch { return json({ error: 'Send JSON: { "clientId": "..." }.' }, 400); }
    const auth = data.auth, orgId = auth.org.id;
    const c = await loadClient(env, auth, b && b.clientId, { columns: 'id, name, website' });
    if (!c) return json({ error: 'Client not found.' }, 404);
    if (!c.website) return json({ error: 'Add the client\'s website address first; the research starts from it.' }, 422);
    if (!(await allowAttempt(env, `cres:${orgId}`, 20, 3600))) return json({ error: 'Too many research requests. Try again later.' }, 429);
    const quota = await consume(env, auth, 'client_detect');
    if (!quota.ok) return limitResponse(quota, 'client_detect');
    let out;
    try { out = await research(env, { name: c.name, website: c.website, orgName: auth.org.name, orgId }); }
    catch (e) { console.error('client research failed', (e && e.message) || e); return json({ error: 'The research could not be completed. Try again in a moment.' }, 502); }
    if (out.empty) return json({ error: 'Nothing about this client could be read online right now. Check the website address and try again.', code: 'nothing_found' }, 422);
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('INSERT INTO client_research (client_id, org_id, result, model, created_at) VALUES (?,?,?,?,?) ON CONFLICT(client_id) DO UPDATE SET result = excluded.result, model = excluded.model, created_at = excluded.created_at')
        .bind(c.id, orgId, JSON.stringify(out.result), out.model, now).run();
    return json({ research: out.result, model: out.model, createdAt: now }, 200, { 'Cache-Control': 'no-store' });
}
