// Time-based one-time passwords (RFC 6238, SHA-1, 6 digits, 30 seconds: what every authenticator app expects),
// and at-rest encryption for the stored secret. WebCrypto only, so it runs in Workers and in Node tests.
import { sha256 } from './intel.js';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const enc = (t) => new TextEncoder().encode(t);
export const STEP_SECONDS = 30;

export function base32Encode(bytes) {
    let bits = 0, value = 0, out = '';
    for (const b of bytes) {
        value = (value << 8) | b; bits += 8;
        while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += B32[(value << (5 - bits)) & 31];
    return out;
}

export function base32Decode(text) {
    const clean = String(text).toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = 0, value = 0;
    const out = [];
    for (const ch of clean) {
        value = (value << 5) | B32.indexOf(ch); bits += 5;
        if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    }
    return new Uint8Array(out);
}

export const newSecret = () => base32Encode(crypto.getRandomValues(new Uint8Array(20)));

async function hotp(secretBase32, counter) {
    const key = await crypto.subtle.importKey('raw', base32Decode(secretBase32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
    const msg = new ArrayBuffer(8);
    const view = new DataView(msg);
    view.setUint32(0, Math.floor(counter / 2 ** 32));
    view.setUint32(4, counter >>> 0);
    const h = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
    const o = h[19] & 15;
    const code = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
    return String(code % 1e6).padStart(6, '0');
}

export const stepFor = (nowMs = Date.now()) => Math.floor(nowMs / 1000 / STEP_SECONDS);
export const totpCode = (secret, nowMs = Date.now()) => hotp(secret, stepFor(nowMs));

/**
 * Checks a 6-digit code, allowing one step of clock drift either way. Returns the accepted step, or null.
 * `lastStep` is the newest step already used: anything at or before it is refused, so a code cannot be replayed.
 */
export async function verifyTotp(secret, code, { nowMs = Date.now(), lastStep = 0 } = {}) {
    const c = String(code || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(c)) return null;
    const now = stepFor(nowMs);
    let accepted = null;
    for (const step of [now - 1, now, now + 1]) {
        if (step <= lastStep) continue;
        const expected = await hotp(secret, step);
        let diff = 0;
        for (let i = 0; i < 6; i++) diff |= expected.charCodeAt(i) ^ c.charCodeAt(i); // constant-time compare, always runs all three steps
        if (diff === 0 && accepted === null) accepted = step;
    }
    return accepted;
}

export const otpauthUri = (secret, email, issuer = 'PRVAiL') =>
    `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP_SECONDS}`;

// --- at-rest encryption of the secret ---
export const mfaConfigured = (env) => !!(env && env.MFA_ENCRYPTION_KEY && String(env.MFA_ENCRYPTION_KEY).length >= 32);
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function aesKey(env) {
    const raw = await crypto.subtle.digest('SHA-256', enc(String(env.MFA_ENCRYPTION_KEY)));
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function encryptSecret(env, secret) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(env), enc(secret));
    return `${b64(iv)}:${b64(ct)}`;
}
export async function decryptSecret(env, stored) {
    const [iv, ct] = String(stored).split(':');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(env), unb64(ct));
    return new TextDecoder().decode(pt);
}

// --- recovery codes ---
export function newRecoveryCodes(n = 8) {
    return Array.from({ length: n }, () => {
        const b = crypto.getRandomValues(new Uint8Array(5));
        const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 5)}-${hex.slice(5)}`;
    });
}
export const hashRecovery = (code) => sha256(String(code).toLowerCase().replace(/[^a-f0-9]/g, ''));
