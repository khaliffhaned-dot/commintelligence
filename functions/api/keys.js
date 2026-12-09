import { json } from '../_lib/intel.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { body, clip, now } from '../_lib/workflow.js';
import { newKey, hashKey } from '../_lib/apikeys.js';

// API keys: let another tool READ coverage (never change anything). Owner only. The key is shown once; only a hash is kept.
// GET    /api/keys              -> { keys } (name, first characters, last used; never the key)
// POST   /api/keys { name }     -> { key } shown once
// DELETE /api/keys?id=          -> revokes it
const MAX_KEYS = 10;

export async function onRequestGet({ env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const { results } = await env.DB.prepare('SELECT id, name, prefix, created_at AS createdAt, last_used_at AS lastUsedAt, revoked_at AS revokedAt FROM api_keys WHERE org_id = ? ORDER BY created_at DESC LIMIT 50').bind(data.auth.org.id).all();
    return json({ keys: results, readsOnly: true }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const { b, error } = await body(request); if (error) return error;
    const name = clip(b.name, 80);
    if (!name) return json({ error: 'Give the key a name, such as the tool that will use it.' }, 400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM api_keys WHERE org_id = ? AND revoked_at IS NULL').bind(data.auth.org.id).first();
    if (n.n >= MAX_KEYS) return json({ error: `At most ${MAX_KEYS} active keys. Revoke one first.` }, 400);
    const key = newKey(), id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO api_keys (id, org_id, name, prefix, key_hash, created_by, created_at) VALUES (?,?,?,?,?,?,?)').bind(id, data.auth.org.id, name, key.slice(0, 10), await hashKey(key), data.auth.user.id, now()).run();
    await auditAs(env, data, request, 'api_key.create', id, name);
    return json({ ok: true, id, key, note: 'Copy it now. It is not shown again.' }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestDelete({ request, env, data }) {
    const denied = requireOwner(data); if (denied) return denied;
    const id = new URL(request.url).searchParams.get('id') || '';
    const r = await env.DB.prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND org_id = ? AND revoked_at IS NULL').bind(now(), id, data.auth.org.id).run();
    if (!r.meta.changes) return json({ error: 'Key not found, or already revoked.' }, 404);
    await auditAs(env, data, request, 'api_key.revoke', id, null);
    return json({ ok: true });
}
