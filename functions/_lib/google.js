// Sign in with Google: checking the ID token Google gives the browser. Nothing here trusts the browser: the token is verified on the server against
// Google's published keys, for this app's client ID, before anyone is signed in.
// Configuration: GOOGLE_CLIENT_ID (a public value, set as a plain variable in the Cloudflare Pages project; leave it unset to switch the feature off).
export const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const CLOCK_SKEW = 60; // seconds of tolerance for a clock that is a little off
const KEYS_TTL = 3600;

export class GoogleError extends Error { constructor(message) { super(message); this.name = 'GoogleError'; } }
export const googleConfigured = (env) => !!(env && typeof env.GOOGLE_CLIENT_ID === 'string' && /^[\w.-]+\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID.trim()));

const b64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(s).length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const parseJson = (bytes) => { try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new GoogleError('The token is not readable.'); } };

let memo = null; // { at, keys } kept for the life of this worker, so most sign-ins do not fetch the keys at all
async function signingKeys(env, fetchFn) {
    const now = Date.now();
    if (memo && now - memo.at < KEYS_TTL * 1000) return memo.keys;
    let keys = null;
    if (env.CACHE) { try { keys = await env.CACHE.get('google:jwks', 'json'); } catch { /* fetch instead */ } }
    if (!keys) {
        let res;
        try { res = await fetchFn(JWKS_URL, { headers: { Accept: 'application/json' } }); } catch { throw new GoogleError('Google\'s keys could not be fetched.'); }
        if (!res.ok) throw new GoogleError('Google\'s keys could not be fetched.');
        const body = await res.json().catch(() => null);
        keys = body && Array.isArray(body.keys) ? body.keys : null;
        if (!keys || !keys.length) throw new GoogleError('Google\'s keys were not readable.');
        if (env.CACHE) { try { await env.CACHE.put('google:jwks', JSON.stringify(keys), { expirationTtl: KEYS_TTL }); } catch { /* not cached */ } }
    }
    memo = { at: now, keys };
    return keys;
}

/**
 * Checks a Google ID token (a signed JWT) and returns who it is for: { email, name, sub }.
 * It must be signed by one of Google's current keys (RS256), issued by Google for this app's client ID, not expired, and carry an email Google has verified.
 * Anything else throws GoogleError.
 */
export async function verifyGoogleIdToken(env, credential, { fetchFn = fetch, now = Math.floor(Date.now() / 1000) } = {}) {
    if (!googleConfigured(env)) throw new GoogleError('Google sign-in is not set up.');
    const parts = typeof credential === 'string' ? credential.split('.') : [];
    if (parts.length !== 3) throw new GoogleError('The token is not a sign-in token.');
    const header = parseJson(b64u(parts[0])), payload = parseJson(b64u(parts[1]));
    if (header.alg !== 'RS256' || !header.kid) throw new GoogleError('The token is signed in a way that is not accepted.');

    let keys = await signingKeys(env, fetchFn);
    let jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) { memo = null; if (env.CACHE) { try { await env.CACHE.delete('google:jwks'); } catch { /* ignore */ } } keys = await signingKeys(env, fetchFn); jwk = keys.find((k) => k.kid === header.kid); } // Google rotates keys: look once more
    if (!jwk) throw new GoogleError('The token was signed with an unknown key.');
    let ok = false;
    try {
        const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
        ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
    } catch { ok = false; }
    if (!ok) throw new GoogleError('The token signature is not valid.');

    if (!ISSUERS.includes(payload.iss)) throw new GoogleError('The token was not issued by Google.');
    if (payload.aud !== env.GOOGLE_CLIENT_ID.trim()) throw new GoogleError('The token was issued for a different app.');
    if (typeof payload.exp !== 'number' || payload.exp < now - CLOCK_SKEW) throw new GoogleError('The token has expired.');
    if (typeof payload.iat === 'number' && payload.iat > now + CLOCK_SKEW) throw new GoogleError('The token is dated in the future.');
    const email = String(payload.email || '').trim().toLowerCase();
    if (!email || payload.email_verified !== true) throw new GoogleError('Google has not verified that email address.');
    if (typeof payload.sub !== 'string' || !payload.sub) throw new GoogleError('The token has no account id.');
    return { email, name: String(payload.name || '').slice(0, 80), sub: payload.sub };
}

/** Forget the cached keys (for tests). */
export function resetGoogleKeyCache() { memo = null; }
