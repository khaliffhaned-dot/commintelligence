// Audit trail: a record of security-relevant actions, per organisation. Writing an entry never fails the request it describes.
import { json } from './intel.js';

export const RETENTION_DAYS = 400;

/** Masks a network address for storage: the last IPv4 octet, or all but the first four IPv6 groups, is dropped. */
export function maskIp(ip) {
    const s = String(ip || '');
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s.split('.').slice(0, 3).join('.') + '.x';
    if (s.includes(':')) return s.split(':').slice(0, 4).join(':') + '::x';
    return null;
}

export const requestIp = (request) => (request && request.headers && request.headers.get('CF-Connecting-IP')) || null;
/** The browser or program that made the request, trimmed. Control characters are dropped so a hostile value cannot mangle a log view. */
export const requestAgent = (request) => {
    const ua = request && request.headers && request.headers.get('User-Agent');
    const clean = ua ? String(ua).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) : '';
    return clean || null;
};

/**
 * Records one action. `orgId` is the organisation it belongs to ('system' for site-wide events).
 * `detail` should be short and must never contain secrets, passwords or tokens.
 */
export async function audit(env, { orgId, userId = null, actor = null, action, target = null, detail = null, request = null }) {
    try {
        await env.DB.prepare('INSERT INTO audit_log (id, org_id, user_id, actor, action, target, detail, ip, created_at, user_agent) VALUES (?,?,?,?,?,?,?,?,?,?)')
            .bind(crypto.randomUUID(), orgId || 'system', userId, actor ? String(actor).slice(0, 254) : null, action, target ? String(target).slice(0, 200) : null,
                detail ? String(detail).slice(0, 300) : null, maskIp(requestIp(request)), Math.floor(Date.now() / 1000), requestAgent(request)).run();
    } catch (e) {
        console.error('audit write failed', e && e.message);
    }
}

/** Shortcut for a signed-in request: takes the organisation, person and network address from it. */
export const auditAs = (env, data, request, action, target = null, detail = null) => {
    data._audited = true; // tells the API middleware this request already has a specific audit entry, so it adds no generic one
    // Reading the person off the request must not be able to fail the request either (a half-built auth object is recorded as far as it goes).
    const a = (data && data.auth) || {};
    return audit(env, { orgId: a.org && a.org.id, userId: (a.user && a.user.id) || null, actor: (a.user && a.user.email) || null, action, target, detail, request });
};

export { json };
