import { getAuth, json } from '../../_lib/auth.js';
import { emailConfigured } from '../../_lib/email.js';

// GET /api/auth/me -> { authenticated, user, org, role, emailEnabled }
export async function onRequestGet({ request, env }) {
    const auth = await getAuth(request, env);
    if (!auth) return json({ authenticated: false, emailEnabled: emailConfigured(env) }, 200, { 'Cache-Control': 'no-store' });
    return json({ authenticated: true, ...auth, emailEnabled: emailConfigured(env) }, 200, { 'Cache-Control': 'no-store' });
}
