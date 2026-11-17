// Role checks. Roles: owner (manages the organisation, team, objectives, snapshots and data pulls) and member (uses the app).
import { json } from './intel.js';

/** Returns a 403 Response unless the signed-in user owns the organisation; null when allowed. */
export function requireOwner(data) {
    const auth = data && data.auth;
    if (!auth) return json({ error: 'Please sign in.' }, 401);
    if (auth.role !== 'owner') return json({ error: 'Only an organisation owner can do this.' }, 403);
    return null;
}
