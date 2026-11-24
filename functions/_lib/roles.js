// Role checks. Roles: owner (manages the organisation, team, objectives, snapshots and data pulls) and member (uses the app).
import { json } from './intel.js';

export const ADMIN_EMAIL = 'admin@prvail.local'; // the account reached with the admin passcode (see api/auth/admin.js)

/** Addresses that sign-up, invitations and accepting an invitation must refuse (the admin account lives here). */
export const isReservedEmail = (email) => /@([^@]+\.)?prvail\.local$/i.test(String(email || '').trim());

/** Returns a 403 Response unless the signed-in user is the site admin (not just an organisation owner); null when allowed. */
export function requireSiteAdmin(data) {
    const auth = data && data.auth;
    if (!auth) return json({ error: 'Please sign in.' }, 401);
    // Named platform administrators (users.platform_admin, which only counts while their two-step sign-in is on), or the legacy passcode account.
    const named = auth.user.platformAdmin === true;
    const legacy = auth.user.email === ADMIN_EMAIL;
    if (!(named || legacy) || auth.role !== 'owner') return json({ error: 'Only the site admin can do this.' }, 403);
    return null;
}

/** Returns a 403 Response unless the signed-in user owns the organisation; null when allowed. */
export function requireOwner(data) {
    const auth = data && data.auth;
    if (!auth) return json({ error: 'Please sign in.' }, 401);
    if (auth.role !== 'owner') return json({ error: 'Only an organisation owner can do this.' }, 403);
    return null;
}
