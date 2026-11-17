import { getAuth, json, sessionCookie } from '../../_lib/auth.js';
import { emailConfigured } from '../../_lib/email.js';

// GET /api/auth/me -> { authenticated, user, org, role, emailEnabled }
export async function onRequestGet({ request, env }) {
    const auth = await getAuth(request, env);
    if (!auth) return json({ authenticated: false, emailEnabled: emailConfigured(env) }, 200, { 'Cache-Control': 'no-store' });
    const headers = { 'Cache-Control': 'no-store' };
    if (auth.session.renewCookieSeconds) headers['Set-Cookie'] = sessionCookie(auth._token, auth.session.renewCookieSeconds);
    return json({ authenticated: true, user: auth.user, org: auth.org, role: auth.role, emailEnabled: emailConfigured(env) }, 200, headers);
}
