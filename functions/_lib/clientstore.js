// Client storage helpers: logos in R2, and deleting a client with everything that belongs to it.

export const LOGO_PATH = '/api/client-logo';
export const RETENTION_DAYS_ARCHIVED = 30;
const LOGO_PATTERN = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/;
const EXT = { png: 'png', jpeg: 'jpg', webp: 'webp', gif: 'gif' };

export const logoKey = (orgId, clientId) => `${orgId}/logos/${clientId}`;

/** Splits a validated data URL into its type and bytes. Returns null if it is not a small inline image. */
export function decodeLogo(dataUrl) {
    const m = LOGO_PATTERN.exec(String(dataUrl || ''));
    if (!m) return null;
    try {
        const bin = atob(m[2]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return { type: `image/${m[1]}`, ext: EXT[m[1]], bytes };
    } catch { return null; }
}

/** Puts a logo in R2. Returns the key, or null when storage is not available (the caller then keeps it in the database). */
export async function putLogo(env, orgId, clientId, dataUrl) {
    if (!env.REPORTS) return null;
    const logo = decodeLogo(dataUrl);
    if (!logo) return null;
    const key = logoKey(orgId, clientId);
    await env.REPORTS.put(key, logo.bytes, { httpMetadata: { contentType: logo.type } });
    return key;
}

export async function removeLogo(env, key) {
    if (!env.REPORTS || !key) return;
    try { await env.REPORTS.delete(key); } catch (e) { console.error('logo delete failed', e && e.message); }
}

/** The address the browser uses to show a client's logo. `v` changes when the client does, so a new logo is never served from cache. */
export const logoUrlFor = (r) => (r.logo_key || r.logo_data_url ? `${LOGO_PATH}?id=${encodeURIComponent(r.id)}&v=${r.updated_at}` : undefined);

/** The statements that delete a client and everything belonging to it. Run them in ONE batch so it is all or nothing. */
export function clientDeleteStatements(env, orgId, id) {
    return [
        env.DB.prepare('DELETE FROM indicator_values WHERE org_id = ? AND indicator_id IN (SELECT id FROM indicators WHERE org_id = ? AND client_id = ?)').bind(orgId, orgId, id),
        env.DB.prepare('DELETE FROM indicators WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM objectives WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM wa_messages WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM wa_connections WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM fb_mentions WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM fb_pages WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('DELETE FROM client_access WHERE org_id = ? AND client_id = ?').bind(orgId, id),
        env.DB.prepare('UPDATE pitches SET client_id = NULL WHERE org_id = ? AND client_id = ?').bind(orgId, id), // pitches stay, no longer tied to a client
        env.DB.prepare('DELETE FROM clients WHERE id = ? AND org_id = ?').bind(id, orgId),
    ];
}

/** Permanently deletes clients that have been archived longer than the retention period. Returns how many were removed. */
export async function purgeArchivedClients(env, now = Math.floor(Date.now() / 1000)) {
    const cutoff = now - RETENTION_DAYS_ARCHIVED * 86400;
    const { results } = await env.DB.prepare('SELECT id, org_id, logo_key FROM clients WHERE archived_at IS NOT NULL AND archived_at <= ? LIMIT 50').bind(cutoff).all();
    for (const c of results) {
        await env.DB.batch(clientDeleteStatements(env, c.org_id, c.id));
        await removeLogo(env, c.logo_key);
        try {
            await env.DB.prepare('INSERT INTO audit_log (id, org_id, action, target, detail, created_at) VALUES (?,?,?,?,?,?)')
                .bind(crypto.randomUUID(), c.org_id, 'client.purge', c.id, `archived more than ${RETENTION_DAYS_ARCHIVED} days`, now).run();
        } catch (e) { console.warn('purge audit skipped', e && e.message); }
    }
    return results.length;
}
