// Who a request belongs to, and what that organisation may touch. In this product the tenant is the organisation, and its column is org_id.
//
// The rules the rest of the code follows, and tests/tenant-isolation.test.js enforces:
//   1. Every table that holds an organisation's data has an org_id column, and every query on it names org_id.
//   2. The organisation comes from the signed-in session (data.auth.org.id), NEVER from the request body or the address.
//   3. Anything an organisation owns in object storage lives under "<orgId>/". The only other areas are the platform's own: "backups/".
//   4. Some data is shared on purpose: the news archive (items, social_posts), and platform configuration (feeds). Each is listed, with its
//      reason, in the isolation test, so a new table cannot be added without deciding which kind it is.

export class TenantError extends Error {
    constructor(message = 'This request has no organisation.') { super(message); this.name = 'TenantError'; }
}

/** The organisation id of a signed-in request (what the API middleware put in `data`). Throws TenantError if there is none. */
export function getTenantId(data) {
    const id = data && data.auth && data.auth.org && data.auth.org.id;
    if (typeof id !== 'string' || !id) throw new TenantError();
    return id;
}

/** An object-storage key inside the request's own organisation area: tenantKey(data, 'logos', clientId) -> "<orgId>/logos/<clientId>". */
export function tenantKey(data, ...parts) {
    const clean = parts.map(String);
    if (!clean.length || clean.some((p) => !p || p.includes('..') || p.includes('/') || p.includes('\\'))) throw new TenantError('That is not a valid storage path.');
    return `${getTenantId(data)}/${clean.join('/')}`;
}

/**
 * Whether an object-storage key is inside the request's own organisation area. For a key that came from the caller (a query string),
 * which must never be trusted to name another organisation's file. Rejects "..", backslashes and encoded separators.
 */
export function isTenantKey(data, key) {
    if (typeof key !== 'string' || key.length > 300) return false;
    if (key.includes('..') || key.includes('\\') || /%2e|%2f|%5c/i.test(key)) return false;
    return key.startsWith(`${getTenantId(data)}/`) && key.length > getTenantId(data).length + 1;
}
