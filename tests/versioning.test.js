import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, signUp, load, site } from './helpers.js';
import { routes } from '../scripts/route-map.mjs';
import { buildRegistry } from '../scripts/build-api-registry.mjs';
import { ROUTES } from '../functions/api/v1/_registry.js';

// /api/v1/<route> is the versioned name of every route. It must be the SAME route: same code, same gates, same answers.
let ip = 0;
async function v1(env, path, method = 'GET', { body, cookie, headers = {}, qs = '' } = {}) {
    const mw = await load('functions/api/_middleware.js');
    const alias = await load('functions/api/v1/[[path]].js');
    const init = { method, headers: { 'CF-Connecting-IP': `10.9.${Math.floor(++ip / 250)}.${ip % 250}`, 'X-Requested-With': 'fetch', ...headers } };
    if (cookie) init.headers.Cookie = cookie;
    if (body !== undefined) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
    const request = new Request(`https://app.example.com/api/v1/${path}${qs}`, init);
    const data = {};
    const res = await mw.onRequest({ request, env, data, next: () => alias.onRequest({ request, env, data }) });
    let parsed = null; try { parsed = await res.clone().json(); } catch { /* empty */ }
    return { status: res.status, body: parsed, headers: res.headers };
}

// ---- the registry ----

test('registry: lists every API route that exists, and nothing else, and is up to date', () => {
    const onDisk = fs.readFileSync(new URL('../functions/api/v1/_registry.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(onDisk, buildRegistry(), 'run: npm run build:registry');
    const apiRoutes = routes().filter((r) => r.url.startsWith('/api/')).map((r) => r.url).sort();
    assert.deepEqual(Object.keys(ROUTES).sort(), apiRoutes);
    assert.ok(!Object.keys(ROUTES).some((u) => u.includes('v1')), 'the alias is not a route of its own');
    assert.ok(!Object.keys(ROUTES).some((u) => u.startsWith('/webhooks')), 'the WhatsApp webhook is not versioned: its address is registered with Meta');
    assert.ok(apiRoutes.length >= 50);
});

// ---- the header ----

/** Runs a request through the real middleware at an UNVERSIONED address and returns the raw Response (the shared api() helper hides headers). */
async function plain(env, path, { cookie, method = 'GET' } = {}) {
    const mw = await load('functions/api/_middleware.js');
    const handler = await load(`functions/api/${path}.js`);
    const h = handler['onRequest' + method.charAt(0) + method.slice(1).toLowerCase()];
    const request = new Request(`https://app.example.com/api/${path}`, { method, headers: { 'CF-Connecting-IP': `10.7.${Math.floor(++ip / 250)}.${ip % 250}`, 'X-Requested-With': 'fetch', ...(cookie ? { Cookie: cookie } : {}) } });
    const data = {};
    return mw.onRequest({ request, env, data, next: () => h({ request, env, data }) });
}

test('every API response says which version it is: successes, refusals, missing routes and errors, at either address', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const responses = {
        'health (public)': await plain(env, 'health'),
        'plan, signed in': await plain(env, 'plan', { cookie: u.cookie }),
        'plan, signed out (401)': await plain(env, 'plan'),
        'v1 plan, signed in': (await v1(env, 'plan', 'GET', { cookie: u.cookie })),
        'v1 unknown route (404)': (await v1(env, 'does-not-exist', 'GET', { cookie: u.cookie })),
        'v1 wrong method (405)': (await v1(env, 'plan', 'PUT', { cookie: u.cookie, body: {} })),
        'v1 signed out (401)': (await v1(env, 'plan', 'GET', {})),
    };
    for (const [name, r] of Object.entries(responses)) assert.equal(r.headers.get('X-API-Version'), '1', name);
    assert.ok(responses['plan, signed in'].headers.get('X-Request-Id'), 'and the request id is still there');
    assert.deepEqual([responses['v1 unknown route (404)'].status, responses['v1 wrong method (405)'].status, responses['plan, signed out (401)'].status], [404, 405, 401]);
});

test('an unexpected error is a JSON 500 that still carries the version and the request id', async () => {
    const mw = await load('functions/api/_middleware.js');
    const request = new Request('https://app.example.com/api/v1/plan', { headers: { 'CF-Connecting-IP': '10.6.6.6' } });
    const res = await mw.onRequest({ request, env: makeEnv(), data: {}, next: async () => { throw new Error('boom'); } });
    // The boundary is reached through the health path (public, so it gets as far as `next`).
    const health = await mw.onRequest({ request: new Request('https://app.example.com/api/v1/health', { headers: { 'CF-Connecting-IP': '10.6.6.7' } }), env: makeEnv(), data: {}, next: async () => { throw new Error('boom'); } });
    assert.equal(health.status, 500);
    assert.equal(health.headers.get('X-API-Version'), '1');
    assert.ok((await health.json()).requestId);
    assert.equal(res.headers.get('X-API-Version'), '1', 'whatever the outcome, the version is stamped');
});

// ---- the alias is the same route ----

test('alias: /api/v1/<route> gives the same answer as /api/<route>', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Alias Agency' });
    const a = await api(env, 'plan', 'GET', { cookie: u.cookie });
    const b = await v1(env, 'plan', 'GET', { cookie: u.cookie });
    assert.equal(b.status, 200);
    assert.deepEqual(b.body, a.body);
    // a write through the versioned name is visible through the other, because it is one route and one database
    const made = await v1(env, 'clients', 'POST', { cookie: u.cookie, body: site('Versioned Client') });
    assert.equal(made.status, 200);
    const list = await api(env, 'clients', 'GET', { cookie: u.cookie });
    assert.ok(list.body.clients.some((c) => c.name === 'Versioned Client'));
    assert.deepEqual((await v1(env, 'clients', 'GET', { cookie: u.cookie })).body.clients.map((c) => c.id), list.body.clients.map((c) => c.id));
    // nested routes, query strings and a trailing slash
    assert.equal((await v1(env, 'auth/me', 'GET', { cookie: u.cookie })).status, 200);
    assert.equal((await v1(env, 'clients/', 'GET', { cookie: u.cookie })).status, 200);
    assert.equal((await v1(env, 'feed', 'GET', { cookie: u.cookie, qs: '?limit=3' })).status, 200);
});

test('alias: a signed-out caller is refused exactly as at the unversioned address', async () => {
    const env = makeEnv();
    const plain = await api(env, 'plan', 'GET', {});
    const versioned = await v1(env, 'plan', 'GET', {});
    assert.deepEqual([versioned.status, versioned.body], [plain.status, plain.body]);
    assert.equal(versioned.status, 401);
});

// ---- the rules cannot be skipped by using the other name ----

test('alias: the verified-email gate on paid features applies at /api/v1/claim too', async () => {
    const env = makeEnv({ email: true, ai: { run: async () => ({ response: '{}' }) } });
    const u = await signUp(env); // email is set up and this person has not confirmed theirs
    const plain = await api(env, 'claim', 'POST', { cookie: u.cookie, body: { claim: 'Bank Negara froze all accounts today' } });
    const versioned = await v1(env, 'claim', 'POST', { cookie: u.cookie, body: { claim: 'Bank Negara froze all accounts today' } });
    assert.equal(plain.status, 403);
    assert.equal(versioned.status, 403, 'the other name must not be a way around the gate');
    assert.equal(versioned.body.code, 'email_unverified');
});

test('alias: a read-only viewer cannot write through /api/v1 either', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    env.sql.prepare("UPDATE memberships SET role = 'viewer'").run();
    const r = await v1(env, 'clients', 'POST', { cookie: u.cookie, body: site('Nope') });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'read_only');
    assert.equal((await v1(env, 'clients', 'GET', { cookie: u.cookie })).status, 200, 'but they can read');
});

test('alias: the CSRF header is required for writes through /api/v1 too', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const r = await v1(env, 'clients', 'POST', { cookie: u.cookie, body: site('X'), headers: { 'X-Requested-With': 'nope' } });
    assert.equal(r.status, 403);
});

test('alias: the machine and scheduler routes keep their own credentials under /api/v1', async () => {
    const SECRET = 'cron-secret-0123456789abcdef-long';
    const env = makeEnv({ ai: { run: async () => ({ caption: 'x' }) }, extra: { CRON_SECRET: SECRET } });
    assert.equal((await v1(env, 'vision/analyze', 'POST', { body: {} })).status, 401, 'vision needs its bearer token');
    assert.equal((await v1(env, 'vision/analyze', 'POST', { body: {}, headers: { Authorization: `Bearer ${SECRET}` } })).status, 400, 'with it, the route itself answers');
    assert.equal((await v1(env, 'cron/pull', 'POST', {})).status, 404, 'the scheduler endpoint is hidden without its secret');
    assert.equal((await v1(env, 'cron/backup', 'POST', {})).status, 404);
    const health = await v1(env, 'health', 'GET', {});
    assert.equal(health.status, 200, 'health stays public');
    assert.equal(health.body.ok, true);
});

test('alias: the auth routes stay open to the signed-out under /api/v1', async () => {
    const env = makeEnv();
    const r = await v1(env, 'auth/config', 'GET', {});
    assert.equal(r.status, 200);
});

// ---- bad addresses ----

test('alias: unknown routes are a JSON 404, a missing method is a 405 that says what is allowed, and odd names cannot reach anything', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    // (Dot-segments such as ../ are collapsed by the URL parser before a request exists, so they cannot arrive; encoded slashes and doubled slashes can.)
    for (const p of ['nope', 'clients/extra', '', '__proto__', 'constructor', 'toString', 'plan%2Fx', 'clients%2F..%2Fplan', '/plan']) {
        const r = await v1(env, p, 'GET', { cookie: u.cookie });
        assert.equal(r.status, 404, `"${p}"`);
        assert.equal(r.body.error, 'Not found.');
    }
    // Trailing slashes are tolerated. That cannot skip a rule: the middleware matches by prefix, so extra slashes still match; and the one
    // exact-match rule (the public /api/health) becomes STRICTER with a trailing slash, never looser.
    assert.equal((await v1(env, 'plan//', 'GET', { cookie: u.cookie })).status, 200);
    assert.equal((await v1(env, 'health/', 'GET', {})).status, 401, 'health is public only at its exact address');
    const r = await v1(env, 'plan', 'DELETE', { cookie: u.cookie });
    assert.equal(r.status, 405);
    assert.equal(r.headers.get('Allow'), 'GET');
    assert.equal((await v1(env, 'plan', 'HEAD', { cookie: u.cookie })).status, 200, 'a HEAD is answered like its GET');
});

// ---- the documentation ----

test('the route map and changelog describe the versioning', () => {
    const doc = fs.readFileSync(new URL('../docs/API.md', import.meta.url), 'utf8');
    assert.match(doc, /\/api\/v1\//);
    assert.match(doc, /X-API-Version: 1/);
    assert.ok(!doc.includes('[[path]]'), 'the alias is not listed as a route');
    const log = fs.readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
    assert.match(log, /\/api\/v1/);
    assert.match(log, /breaking/i);
});
