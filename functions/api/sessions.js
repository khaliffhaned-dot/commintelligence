import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { ABSOLUTE_SESSION_DAYS } from '../_lib/auth.js';

/** A readable device name from a User-Agent string. Only used for display. */
function deviceName(ua) {
    const s = String(ua || '');
    const browser = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'Browser';
    const os = /Windows/.test(s) ? 'Windows' : /Android/.test(s) ? 'Android' : /iPhone|iPad|iOS/.test(s) ? 'iOS' : /Mac OS X|Macintosh/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : '';
    return os ? `${browser} on ${os}` : browser;
}

// GET    /api/sessions               -> the signed-in person's own sessions (devices), with the current one marked
// DELETE /api/sessions?id=...        -> sign one of them out (the id is a short public handle, not the token)
// DELETE /api/sessions?others=1      -> sign out every device except this one
// Only the person's own sessions are ever listed or ended.
export async function onRequestGet({ env, data }) {
    const now = Math.floor(Date.now() / 1000);
    const { results } = await env.DB.prepare(
        `SELECT substr(token_hash, 1, 16) AS id, created_at AS createdAt, last_used_at AS lastUsedAt, expires_at AS expiresAt, user_agent AS userAgent, ip
         FROM sessions WHERE user_id = ? AND org_id = ? AND expires_at > ? AND created_at > ? ORDER BY last_used_at DESC`,
    ).bind(data.auth.user.id, data.auth.org.id, now, now - ABSOLUTE_SESSION_DAYS * 86400).all();
    return json({ sessions: results.map((s) => ({ id: s.id, device: deviceName(s.userAgent), ip: s.ip, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt, expiresAt: s.expiresAt, current: s.id === data.auth.session.id })) },
        200, { 'Cache-Control': 'no-store' });
}

export async function onRequestDelete({ request, env, data }) {
    const u = new URL(request.url);
    const userId = data.auth.user.id, orgId = data.auth.org.id;
    if (u.searchParams.get('others')) {
        const res = await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND org_id = ? AND substr(token_hash, 1, 16) != ?').bind(userId, orgId, data.auth.session.id).run();
        const n = (res.meta && res.meta.changes) || 0;
        await auditAs(env, data, request, 'session.revoked', 'other devices', `${n} signed out`);
        return json({ ok: true, ended: n });
    }
    const id = u.searchParams.get('id');
    if (!id || !/^[0-9a-f]{16}$/.test(id)) return json({ error: 'Missing id.' }, 400);
    const res = await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND org_id = ? AND substr(token_hash, 1, 16) = ?').bind(userId, orgId, id).run();
    if (!res.meta || !res.meta.changes) return json({ error: 'Not found.' }, 404);
    await auditAs(env, data, request, 'session.revoked', id === data.auth.session.id ? 'this device' : 'one device');
    return json({ ok: true, current: id === data.auth.session.id });
}
