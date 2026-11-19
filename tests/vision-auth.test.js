import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

// /api/vision/* is a machine endpoint: no browser session, authenticated by `Authorization: Bearer <CRON_SECRET>`.
// The middleware enforces that itself and fails closed, so the route is never reachable by accident.
const SECRET = 'cron-secret-0123456789abcdef-long';
const bearer = (s) => ({ Authorization: `Bearer ${s}` });
const call = (env, headers) => api(env, 'vision/analyze', 'POST', { headers, body: {} }); // empty body: past auth it answers 400, not 401

test('vision: the right bearer token gets past the middleware to the route', async () => {
    const env = makeEnv({ extra: { CRON_SECRET: SECRET } });
    const r = await call(env, bearer(SECRET));
    assert.equal(r.status, 400, 'authenticated: the route itself answers (it wants an image)');
    assert.match(r.body.error, /image/i);
});

test('vision: no token, a wrong token, or a malformed header is refused with 401', async () => {
    const env = makeEnv({ extra: { CRON_SECRET: SECRET } });
    assert.equal((await call(env, {})).status, 401);
    assert.equal((await call(env, bearer('not-the-secret-not-the-secret'))).status, 401);
    assert.equal((await call(env, { Authorization: SECRET })).status, 401, 'the Bearer scheme is required');
    assert.equal((await call(env, { 'X-Cron-Secret': SECRET })).status, 401, 'the cron header does not open this route');
});

test('vision: fails closed when CRON_SECRET is missing or too short (the route has no "dev mode" open door)', async () => {
    assert.equal((await call(makeEnv(), {})).status, 401, 'no secret configured');
    assert.equal((await call(makeEnv(), bearer(''))).status, 401);
    const weak = makeEnv({ extra: { CRON_SECRET: 'short' } });
    assert.equal((await call(weak, bearer('short'))).status, 401, 'a short secret is treated as not configured');
});

test('vision: the admin passcode is not accepted as a bearer token', async () => {
    const env = makeEnv({ extra: { CRON_SECRET: SECRET, ADMIN_PASSCODE: 'admin-passcode-0123456789-long' } });
    assert.equal((await call(env, bearer('admin-passcode-0123456789-long'))).status, 401);
});

test('vision: a signed-in session cookie does not open it, and other routes still need a session', async () => {
    const env = makeEnv({ extra: { CRON_SECRET: SECRET } });
    const u = await signUp(env, { orgName: 'Vision Co' });
    const viaCookie = await api(env, 'vision/analyze', 'POST', { cookie: u.cookie, body: {} });
    assert.equal(viaCookie.status, 401, 'machine endpoint: a user session is not the credential');
    const other = await api(env, 'plan', 'GET', {});
    assert.equal(other.status, 401);
    assert.equal(other.body.error, 'Please sign in.', 'every other route keeps its original session behaviour');
});
