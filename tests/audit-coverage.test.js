import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { audit, requestAgent } from '../functions/_lib/audit.js';

const rows = (env, action) => env.sql.prepare('SELECT * FROM audit_log WHERE action = ? ORDER BY created_at').all(action);

// ---- sign-out ----

test('audit: signing out of a real session is recorded, once, with who and which organisation', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Audit Agency' });
    assert.equal((await api(env, 'auth/logout', 'POST', { cookie: u.cookie })).status, 200);
    const [row] = rows(env, 'logout');
    assert.equal(row.actor, u.email);
    assert.ok(row.user_id && row.org_id !== 'system');
    // The same cookie again is no longer a session: nothing more to record.
    await api(env, 'auth/logout', 'POST', { cookie: u.cookie });
    assert.equal(rows(env, 'logout').length, 1);
});

test('audit: signing out with no session writes nothing and still succeeds', async () => {
    const env = makeEnv();
    assert.equal((await api(env, 'auth/logout', 'POST', {})).status, 200);
    assert.equal((await api(env, 'auth/logout', 'POST', { cookie: 'prvail_session=not-a-real-token' })).status, 200);
    assert.equal(rows(env, 'logout').length, 0);
});

// ---- the browser or program behind an action ----

test('audit: the user agent is stored, trimmed, and cleaned of control characters; none sent means none stored', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    await api(env, 'auth/login', 'POST', { body: { email: u.email, password: u.password }, headers: { 'User-Agent': 'PRVAIL-Test/1.0' } });
    assert.equal(rows(env, 'login.success').at(-1).user_agent, 'PRVAIL-Test/1.0');

    assert.equal(requestAgent(new Request('https://x.example/', { headers: { 'User-Agent': 'A'.repeat(500) } })).length, 200);
    assert.equal(requestAgent(new Request('https://x.example/', { headers: { 'User-Agent': 'Bad\tAgent' } })), 'Bad Agent');
    assert.equal(requestAgent(new Request('https://x.example/')), null);
    assert.equal(requestAgent(null), null);
});

test('audit: a failure to write never fails the request it describes', async () => {
    const broken = { DB: { prepare: () => { throw new Error('db down'); } } };
    await assert.doesNotReject(audit(broken, { orgId: 'o', action: 'x.y' }));
});

// ---- downloads ----

test('audit: downloading the risk summary is recorded; browsing it is not', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    await api(env, 'risk', 'GET', { cookie: u.cookie });
    assert.equal(rows(env, 'risk.export').length, 0, 'the on-screen view is not a download');
    const csv = await api(env, 'risk', 'GET', { cookie: u.cookie, qs: '?format=csv&days=30' });
    assert.equal(csv.status, 200);
    const [row] = rows(env, 'risk.export');
    assert.match(row.detail, /flagged items, last 30 days/);
    assert.equal(row.actor, u.email);
});

// ---- the vision endpoint (a machine caller: no organisation, so its entries are system-wide) ----

const SECRET = 'cron-secret-0123456789abcdef-long';
const visionEnv = (run) => makeEnv({ ai: { run }, extra: { CRON_SECRET: SECRET } });
// The endpoint downloads a web address itself and gives the models the picture, so the test serves a tiny PNG for any address.
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const callVision = async (env, body) => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: true, status: 200, headers: new Headers(), body: new Response(PNG_BYTES).body });
    try { return await api(env, 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}` }, body }); } finally { globalThis.fetch = real; }
};

test('audit: a vision analysis is recorded with its mode, model and the image HOST, and never the image or the URL\'s path or query', async () => {
    const env = visionEnv(async () => ({ caption: 'A cat on a sofa' }));
    const r = await callVision(env, { image: 'https://images.example.com/private/cat-123.jpg?token=SECRET-TOKEN', mode: 'caption' });
    assert.equal(r.status, 200);
    const [row] = rows(env, 'vision.analyze');
    assert.equal(row.org_id, 'system');
    assert.equal(row.actor, 'machine:vision');
    assert.equal(row.target, 'caption');
    assert.match(row.detail, /^ok · images\.example\.com · /);
    assert.doesNotMatch(row.detail, /private|cat-123|SECRET-TOKEN|token/i, 'no path, no query string, no credential');
});

test('audit: a data-URI image is recorded as "data-uri", never its contents', async () => {
    const env = visionEnv(async () => ({ caption: 'x' }));
    await callVision(env, { image: 'data:image/png;base64,' + 'iVBORw0KGgo'.repeat(40), mode: 'caption' });
    const [row] = rows(env, 'vision.analyze');
    assert.match(row.detail, /^ok · data-uri/);
    assert.doesNotMatch(row.detail, /iVBOR|base64/);
});

test('audit: a failed vision analysis is recorded as failed', async () => {
    const env = visionEnv(async () => { throw new Error('model down'); });
    const r = await callVision(env, { image: 'https://images.example.com/a.jpg', mode: 'caption' });
    assert.equal(r.status, 500);
    assert.match(rows(env, 'vision.analyze')[0].detail, /^failed · images\.example\.com/);
});

test('audit: a refused vision request (no token) is not written to the audit log, so strangers cannot fill it', async () => {
    const env = visionEnv(async () => ({ caption: 'x' }));
    const r = await api(env, 'vision/analyze', 'POST', { body: { image: 'https://a.example.com/x.jpg' } });
    assert.equal(r.status, 401);
    assert.equal(rows(env, 'vision.analyze').length, 0);
});
