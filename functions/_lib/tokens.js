// One-time tokens (password reset, email verification, emailed sign-in links). Only a hash is stored; a token works once and expires.
import { newToken } from './auth.js';
import { sha256 } from './intel.js';

export const TOKEN_TTL = { reset: 3600, verify: 3 * 86400, mfa: 300, magic: 900 };

/** Creates a token for a user and returns the raw value (to put in a link). Older unused tokens of the same kind are cancelled. */
export async function createToken(env, userId, purpose) {
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL').bind(now, userId, purpose).run();
    const raw = newToken();
    await env.DB.prepare('INSERT INTO auth_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?,?,?,?,?)')
        .bind(await sha256(raw), userId, purpose, now, now + TOKEN_TTL[purpose]).run();
    return raw;
}

/** Looks at a token without spending it. Returns the user id, or null. Used where a wrong guess must not burn the token (two-step sign-in). */
export async function peekToken(env, raw, purpose) {
    if (typeof raw !== 'string' || raw.length < 20 || raw.length > 200) return null;
    const now = Math.floor(Date.now() / 1000);
    const row = await env.DB.prepare('SELECT user_id FROM auth_tokens WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?').bind(await sha256(raw), purpose, now).first();
    return row ? row.user_id : null;
}

/** Spends a token. Returns the user id, or null when it is unknown, used, expired or for another purpose. Atomic: one winner. */
export async function consumeToken(env, raw, purpose) {
    if (typeof raw !== 'string' || raw.length < 20 || raw.length > 200) return null;
    const hash = await sha256(raw);
    const now = Math.floor(Date.now() / 1000);
    const row = await env.DB.prepare('SELECT user_id FROM auth_tokens WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ?').bind(hash, purpose, now).first();
    if (!row) return null;
    const res = await env.DB.prepare('UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').bind(now, hash).run();
    return res.meta && res.meta.changes === 1 ? row.user_id : null;
}
