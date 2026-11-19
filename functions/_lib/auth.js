// Account/session helpers. Passwords: PBKDF2-SHA256 (WebCrypto). Sessions: random token in an HttpOnly cookie;
// only the SHA-256 of the token is stored in D1.
import { json, sha256 } from './intel.js';
import { maskIp, requestIp, RETENTION_DAYS } from './audit.js';

const PBKDF2_ITERATIONS = 100000; // the Workers runtime maximum
export const SESSION_DAYS = 30;            // a session lasts this long after its last use (sliding)
export const ABSOLUTE_SESSION_DAYS = 90;   // ...but never longer than this from sign-in
const TOUCH_SECONDS = 3600;                // last-use time is written at most this often
export const COOKIE_NAME = 'session';

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const fromHex = (hex) => new Uint8Array(hex.match(/.{2}/g).map((h) => parseInt(h, 16)));

const enc = (t) => new TextEncoder().encode(t);

async function pbkdf2(material, saltHex) {
    const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey('raw', enc(material), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, key, 256);
    return { hash: toHex(bits), salt: toHex(salt) };
}

// Workers caps PBKDF2 at 100,000 rounds. To make a stolen database alone useless for guessing passwords, a secret "pepper"
// (the PASSWORD_PEPPER Worker secret, 16+ characters, kept outside the database) is mixed in first: PBKDF2(HMAC(pepper, password)).
export const pepperConfigured = (env) => !!(env && env.PASSWORD_PEPPER && String(env.PASSWORD_PEPPER).length >= 16);
async function peppered(password, env) {
    const key = await crypto.subtle.importKey('raw', enc(String(env.PASSWORD_PEPPER)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return toHex(await crypto.subtle.sign('HMAC', key, enc(password)));
}

/** Hashes a new password. Returns { hash, salt, version }: version 1 when the pepper was used, otherwise 0. */
export async function hashPassword(password, saltHex, env = null) {
    if (pepperConfigured(env)) return { ...(await pbkdf2(await peppered(password, env), saltHex)), version: 1 };
    return { ...(await pbkdf2(password, saltHex)), version: 0 };
}

function timingSafeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

export async function verifyPassword(password, user, env = null) {
    // A missing user still costs one hash, so response time does not reveal whether an email exists.
    let material = password;
    if (user && user.hash_version === 1) {
        if (!pepperConfigured(env)) { console.error('PASSWORD_PEPPER is missing: accounts with peppered passwords cannot sign in'); await pbkdf2(password, '00'.repeat(16)); return false; }
        material = await peppered(password, env);
    }
    const { hash } = await pbkdf2(material, user ? user.salt : '00'.repeat(16));
    return !!user && timingSafeEqual(hash, user.password_hash);
}

/** After a successful sign-in, moves an account hashed without the pepper onto the peppered hash (only when a pepper is configured). */
export async function upgradePasswordHash(env, user, password) {
    if (!user || user.hash_version === 1 || !pepperConfigured(env)) return false;
    const { hash, salt, version } = await hashPassword(password, null, env);
    await env.DB.prepare('UPDATE users SET password_hash = ?, salt = ?, hash_version = ? WHERE id = ?').bind(hash, salt, version, user.id).run();
    return true;
}

export function newToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function sessionCookie(token, maxAgeSeconds) {
    return `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

function readCookie(request, name) {
    const header = request.headers.get('Cookie') || '';
    for (const part of header.split(';')) {
        const [k, ...v] = part.trim().split('=');
        if (k === name) return v.join('=');
    }
    return null;
}

export async function createSession(env, userId, orgId, request = null) {
    const token = newToken();
    const now = Math.floor(Date.now() / 1000);
    const ua = request && request.headers ? String(request.headers.get('User-Agent') || '').slice(0, 200) : '';
    await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, org_id, created_at, expires_at, last_used_at, user_agent, ip) VALUES (?,?,?,?,?,?,?,?)')
        .bind(await sha256(token), userId, orgId, now, now + SESSION_DAYS * 86400, now, ua || null, maskIp(requestIp(request))).run();
    return token;
}

/**
 * Returns { user, org, role, session } for a valid session cookie, otherwise null.
 * Sessions slide: use extends them (up to ABSOLUTE_SESSION_DAYS from sign-in). `session.renewCookieSeconds` is set when the
 * cookie's lifetime should be refreshed in the response too.
 */
export async function getAuth(request, env) {
    const token = readCookie(request, COOKIE_NAME);
    if (!token) return null;
    const now = Math.floor(Date.now() / 1000);
    const tokenHash = await sha256(token);
    const row = await env.DB.prepare(
        `SELECT u.id AS userId, u.email, u.name, u.email_verified_at AS verifiedAt, u.platform_admin AS platformAdmin, u.totp_enabled_at AS mfaAt, o.id AS orgId, o.name AS orgName, o.trial_ends_at AS trialEndsAt, o.plan AS plan, o.risk_min_conf AS riskMinConf, m.role,
                s.created_at AS createdAt, s.expires_at AS expiresAt, s.last_used_at AS lastUsedAt
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         JOIN orgs o ON o.id = s.org_id
         JOIN memberships m ON m.user_id = s.user_id AND m.org_id = s.org_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND s.created_at > ?`,
    ).bind(tokenHash, now, now - ABSOLUTE_SESSION_DAYS * 86400).first();
    if (!row) return null;

    const session = { id: tokenHash.slice(0, 16) };
    if (now - (row.lastUsedAt || 0) >= TOUCH_SECONDS) {
        // Extend only when less than half the sliding window is left, so most requests write nothing extra.
        const newExpiry = Math.min(now + SESSION_DAYS * 86400, row.createdAt + ABSOLUTE_SESSION_DAYS * 86400);
        const extend = row.expiresAt - now < (SESSION_DAYS * 86400) / 2 && newExpiry > row.expiresAt;
        try {
            await env.DB.prepare('UPDATE sessions SET last_used_at = ?, expires_at = ? WHERE token_hash = ?').bind(now, extend ? newExpiry : row.expiresAt, tokenHash).run();
            if (extend) session.renewCookieSeconds = newExpiry - now;
        } catch (e) { console.error('session touch failed', e && e.message); }
    }
    return { user: { id: row.userId, email: row.email, name: row.name, emailVerified: !!row.verifiedAt, mfaEnabled: !!row.mfaAt, platformAdmin: !!row.platformAdmin && !!row.mfaAt }, org: { id: row.orgId, name: row.orgName, trialEndsAt: row.trialEndsAt ?? null, plan: row.plan || 'free', riskMinConf: row.riskMinConf ?? 60 }, role: row.role, session, _token: token };
}

/** Sliding-window limiter backed by D1. Returns true when the action is allowed. */
export async function allowAttempt(env, key, max, windowSeconds) {
    const now = Math.floor(Date.now() / 1000);
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM auth_attempts WHERE key = ? AND ts > ?').bind(key, now - windowSeconds).first();
    if (n >= max) return false;
    await env.DB.prepare('INSERT INTO auth_attempts (key, ts) VALUES (?, ?)').bind(key, now).run();
    return true;
}

export async function pruneExpired(env) {
    const now = Math.floor(Date.now() / 1000);
    await env.DB.batch([
        env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ? OR created_at <= ?').bind(now, now - ABSOLUTE_SESSION_DAYS * 86400),
        env.DB.prepare('DELETE FROM audit_log WHERE created_at <= ?').bind(now - RETENTION_DAYS * 86400),
        env.DB.prepare('DELETE FROM auth_attempts WHERE ts <= ?').bind(now - 86400),
        env.DB.prepare('DELETE FROM auth_tokens WHERE expires_at <= ? OR used_at IS NOT NULL AND used_at <= ?').bind(now - 86400, now - 86400),
        env.DB.prepare('DELETE FROM invites WHERE expires_at <= ? AND accepted_at IS NULL').bind(now - 30 * 86400),
    ]);
}

/** Ends every session of a user (after a password change or removal from an organisation). */
export async function endUserSessions(env, userId, orgId = null) {
    if (orgId) await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND org_id = ?').bind(userId, orgId).run();
    else await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
}

/** Password rules shared by sign-up, reset and invite acceptance. Returns an error message or null. */
export function passwordProblem(password) {
    if (typeof password !== 'string' || password.length < 10) return 'Password must be at least 10 characters.';
    if (password.length > 200) return 'Password is too long.';
    return null;
}

export const clientIp = (request) => request.headers.get('CF-Connecting-IP') || 'unknown';
export const validEmail = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
export { json };
