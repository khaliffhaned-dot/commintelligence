import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, load } from './helpers.js';

const { verifyGoogleIdToken, googleConfigured, resetGoogleKeyCache, GoogleError } = await load('functions/_lib/google.js');
const CLIENT = '1234567890-abcdefghijklmnop.apps.googleusercontent.com';
const now = () => Math.floor(Date.now() / 1000);

const keyPair = () => crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const kp = await keyPair(), other = await keyPair();
const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function token(claims = {}, { kid = 'k1', key = kp.privateKey, alg = 'RS256' } = {}) {
    const h = b64({ alg, kid, typ: 'JWT' });
    const p = b64({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '1001', email: 'person@example.com', email_verified: true, name: 'A Person', iat: now() - 10, exp: now() + 3000, ...claims });
    const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(h + '.' + p))).toString('base64url');
    return `${h}.${p}.${sig}`;
}
const keysFetch = async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
const env0 = { GOOGLE_CLIENT_ID: CLIENT };
const verify = (cred, env = env0) => { resetGoogleKeyCache(); return verifyGoogleIdToken(env, cred, { fetchFn: keysFetch }); };
const kv = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } }; };

test('only a real-looking Google client ID switches the feature on', () => {
    assert.equal(googleConfigured({ GOOGLE_CLIENT_ID: CLIENT }), true);
    for (const v of [undefined, '', 'not-an-id', 'x.apps.googleusercontent.com.evil.com', '<script>.apps.googleusercontent.com']) assert.equal(googleConfigured({ GOOGLE_CLIENT_ID: v }), false, String(v));
});

test('a genuine token is accepted and gives the verified email, in lower case', async () => {
    const who = await verify(await token({ email: 'Person@Example.com' }));
    assert.equal(who.email, 'person@example.com');
    assert.equal(who.sub, '1001');
});

test('forged, mis-addressed, expired and unverified tokens are all refused', async () => {
    const bad = {
        'signed by someone else': await token({}, { key: other.privateKey }),
        'for another app': await token({ aud: 'other.apps.googleusercontent.com' }),
        'from another issuer': await token({ iss: 'https://evil.example.com' }),
        'expired': await token({ exp: now() - 3600 }),
        'issued in the future': await token({ iat: now() + 7200, exp: now() + 9000 }),
        'email not verified': await token({ email_verified: false }),
        'email_verified as a string': await token({ email_verified: 'true' }),
        'no email': await token({ email: '' }),
        'unknown key id': await token({}, { kid: 'nope' }),
        'an unsigned token (alg none)': await token({}, { alg: 'none' }),
        'a symmetric algorithm': await token({}, { alg: 'HS256' }),
        'not a token': 'abc.def',
    };
    for (const [why, cred] of Object.entries(bad)) await assert.rejects(() => verify(cred), GoogleError, why);
});

test('sign-in route: an existing account signs in with a verified Google token and gets a working session', async () => {
    const realFetch = globalThis.fetch; globalThis.fetch = keysFetch; resetGoogleKeyCache();
    try {
        const env = makeEnv({ extra: { GOOGLE_CLIENT_ID: CLIENT, CACHE: kv() } });
        const u = await signUp(env, { email: 'person@example.com' });
        const r = await api(env, 'auth/google', 'POST', { body: { credential: await token() } });
        assert.equal(r.status, 200);
        assert.equal(r.body.user.email, 'person@example.com');
        assert.ok(r.cookie && r.cookie.startsWith('__Host-') || r.cookie, 'a session cookie is set');
        const me = await api(env, 'auth/me', 'GET', { cookie: r.cookie });
        assert.equal(me.body.authenticated, true);
        assert.equal(me.body.org.id, u.org.id);
        const log = env.sql.prepare("SELECT action FROM audit_log WHERE action = 'login.success.google'").all();
        assert.equal(log.length, 1, 'recorded in the audit log');
    } finally { globalThis.fetch = realFetch; }
});

test('sign-in route: it never creates an account, so Google is not a way around invitations', async () => {
    const realFetch = globalThis.fetch; globalThis.fetch = keysFetch; resetGoogleKeyCache();
    try {
        const env = makeEnv({ extra: { GOOGLE_CLIENT_ID: CLIENT, CACHE: kv() } });
        const r = await api(env, 'auth/google', 'POST', { body: { credential: await token({ email: 'stranger@example.com' }) } });
        assert.equal(r.status, 403);
        assert.equal(r.body.code, 'no_account');
        assert.equal(r.cookie, null);
        assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
    } finally { globalThis.fetch = realFetch; }
});

test('sign-in route: a token works once, and an account with two-step sign-in still has to give its code', async () => {
    const realFetch = globalThis.fetch; globalThis.fetch = keysFetch; resetGoogleKeyCache();
    try {
        const env = makeEnv({ extra: { GOOGLE_CLIENT_ID: CLIENT, CACHE: kv() } });
        await signUp(env, { email: 'person@example.com' });
        const cred = await token();
        assert.equal((await api(env, 'auth/google', 'POST', { body: { credential: cred } })).status, 200);
        assert.equal((await api(env, 'auth/google', 'POST', { body: { credential: cred } })).status, 401, 'the same token cannot be replayed');

        env.sql.prepare("UPDATE users SET totp_secret_enc = 'x', totp_enabled_at = 5 WHERE email = 'person@example.com'").run();
        const r = await api(env, 'auth/google', 'POST', { body: { credential: await token({ sub: '1001', iat: now() - 5 }) } });
        assert.equal(r.status, 200);
        assert.equal(r.body.mfaRequired, true);
        assert.ok(r.body.mfaToken);
        assert.equal(r.cookie, null, 'no session until the code is given');
    } finally { globalThis.fetch = realFetch; }
});

test('sign-in route: off when no client ID is set, and the public config says which', async () => {
    const env = makeEnv();
    const r = await api(env, 'auth/google', 'POST', { body: { credential: 'x'.repeat(200) } });
    assert.equal(r.status, 503);
    assert.equal((await api(env, 'auth/config', 'GET')).body.googleClientId, null);
    const on = makeEnv({ extra: { GOOGLE_CLIENT_ID: CLIENT } });
    assert.equal((await api(on, 'auth/config', 'GET')).body.googleClientId, CLIENT);
});

test('the page allows Google\'s sign-in script and frame, and no more', async () => {
    const fs = await import('node:fs');
    const csp = fs.readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').match(/Content-Security-Policy: ([^\r\n]*)/)[1];
    for (const dir of ['script-src', 'frame-src', 'connect-src', 'style-src']) assert.match(csp.match(new RegExp(dir + ' [^;]*'))[0], /https:\/\/accounts\.google\.com/, dir);
    assert.doesNotMatch(csp.match(/script-src [^;]*/)[0], /'unsafe-inline'|'unsafe-eval'/, 'scripts are still not allowed inline');
});
