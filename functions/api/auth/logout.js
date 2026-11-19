import { sessionCookie, COOKIE_NAME, json } from '../../_lib/auth.js';
import { sha256 } from '../../_lib/intel.js';
import { audit } from '../../_lib/audit.js';

// POST /api/auth/logout: ends the session server-side and clears the cookie. A sign-out of a real session is audited; a request with no
// session (or an expired one) changes nothing and writes nothing.
export async function onRequestPost({ request, env }) {
    const m = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`));
    if (m) {
        const hash = await sha256(m[1]);
        const s = await env.DB.prepare('SELECT s.user_id, s.org_id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?').bind(hash).first();
        await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run();
        if (s) await audit(env, { orgId: s.org_id, userId: s.user_id, actor: s.email, action: 'logout', request });
    }
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
}
