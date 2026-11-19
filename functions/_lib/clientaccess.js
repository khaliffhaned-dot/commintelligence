// Who can see which client. One rule, used everywhere a client or client-keyed data is read:
//   - organisation owners see every client;
//   - everyone else sees a client unless it is restricted AND they are not on its access list;
//   - archived clients are hidden from normal use (loadClient refuses them unless asked).
// Data with no client (client_id IS NULL, organisation-level) is always visible within the organisation.
// tests/clientaccess.test.js fails if a file that reads client-keyed data does not use this module.

/**
 * An SQL condition for a table's client_id column (`col`). Returns { clause, args } to append with AND.
 * It hides rows that belong to a client the person may not see, or that is archived.
 */
export function clientScope(auth, col = 'client_id') {
    const base = `(${col} IS NULL OR ${col} NOT IN (SELECT id FROM clients WHERE org_id = ? AND archived_at IS NOT NULL))`;
    if (auth.role === 'owner') return { clause: base, args: [auth.org.id] };
    return {
        clause: `${base} AND (${col} IS NULL OR ${col} NOT IN (SELECT id FROM clients WHERE org_id = ? AND restricted = 1 AND id NOT IN (SELECT client_id FROM client_access WHERE org_id = ? AND user_id = ?)))`,
        args: [auth.org.id, auth.org.id, auth.org.id, auth.user.id],
    };
}

/** True when clientId is empty (organisation-level data) or names a client this person may use. For single-record handlers. */
export async function canAccessClientId(env, auth, clientId) {
    if (!clientId) return true;
    return !!(await loadClient(env, auth, clientId, { columns: 'id', allowArchived: true }));
}

/** True if this person may see the client row (ignores archived state). */
export const canSee = (auth, client, accessIds) => auth.role === 'owner' || !client.restricted || accessIds.includes(auth.user.id);

/**
 * Loads one client by id for this organisation, or null if it does not exist, belongs to another organisation, is archived
 * (unless allowArchived), or is restricted and the person is not allowed to see it. `columns` defaults to the commonly needed ones.
 */
export async function loadClient(env, auth, id, { columns = 'id, name, industry, watchlist', allowArchived = false } = {}) {
    if (!id) return null;
    const cols = columns.includes('restricted') ? columns : columns + ', restricted';
    const withArchive = cols.includes('archived_at') ? cols : cols + ', archived_at';
    const row = await env.DB.prepare(`SELECT ${withArchive} FROM clients WHERE id = ? AND org_id = ?`).bind(String(id), auth.org.id).first();
    if (!row) return null;
    if (row.archived_at && !allowArchived) return null;
    if (auth.role !== 'owner' && row.restricted) {
        const ok = await env.DB.prepare('SELECT 1 AS x FROM client_access WHERE client_id = ? AND user_id = ? AND org_id = ?').bind(row.id, auth.user.id, auth.org.id).first();
        if (!ok) return null;
    }
    return row;
}
