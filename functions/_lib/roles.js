// Role checks. Roles: owner (manages the organisation, team, objectives, snapshots and data pulls) and member (uses the app).
import { json } from './intel.js';

export const ADMIN_EMAIL = 'admin@prvail.local'; // the account reached with the admin passcode (see api/auth/admin.js)

/** Returns a 403 Response unless the signed-in user is the site admin (not just an organisation owner); null when allowed. */
export function requireSiteAdmin(data) {
    const auth = data && data.auth;
    if (!auth) return json({ error: 'Please sign in.' }, 401);
    if (auth.user.email !== ADMIN_EMAIL || auth.role !== 'owner') return json({ error: 'Only the site admin can do this.' }, 403);
    return null;
}

/** Returns a 403 Response unless the signed-in user owns the organisation; null when allowed. */
export function requireOwner(data) {
    const auth = data && data.auth;
    if (!auth) return json({ error: 'Please sign in.' }, 401);
    if (auth.role !== 'owner') return json({ error: 'Only an organisation owner can do this.' }, 403);
    return null;
}
