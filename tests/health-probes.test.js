import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv } from './helpers.js';

const SECRET = 'cron-secret-0123456789abcdef-long';
/** Counting fakes for the optional services. `fail` makes one of them throw. */
const services = ({ fail = [], hang = [] } = {}) => {
    const calls = { kv: 0, r2: 0, vec: 0, ai: 0 };
    const act = (name, key) => async () => { calls[key]++; if (hang.includes(name)) return new Promise(() => {}); if (fail.includes(name)) throw new Error('internal detail 9f3a'); return null; };
    return {
        calls,
        extra: { CACHE: { get: act('kv', 'kv') }, REPORTS: { head: act('r2', 'r2') }, VECTORIZE: { describe: act('vec', 'vec') } },
        AI: { run: async (model, input) => { calls.ai++; calls.lastModel = model; calls.lastInput = input; if (fail.includes('ai')) throw new Error('model detail 7c1'); return [{ label: 'POSITIVE', score: 0.9 }]; } },
    };
};

test('health: with every service answering it is healthy, and says so for each one', async () => {
    const s = services();
    const env = makeEnv({ ai: s.AI, extra: s.extra });
    const r = await api(env, 'health', 'GET', {});
    assert.equal(r.status, 200);
    assert.equal(r.body.status, 'healthy');
    assert.deepEqual(r.body.checks, { database: 'ok', schema: 'ok', ai: 'configured', search: 'ok', storage: 'ok', cache: 'ok', mfa: 'missing' });
    assert.equal(r.body.ok, true, 'the field existing monitors read is unchanged');
});

test('health: the public check never calls the AI model, however often it is asked', async () => {
    const s = services();
    const env = makeEnv({ ai: s.AI, extra: s.extra });
    for (let i = 0; i < 5; i++) await api(env, 'health', 'GET', {});
    await api(env, 'health', 'GET', { qs: '?deep=1' }); // asking for the deep check without the secret changes nothing
    assert.equal(s.calls.ai, 0);
});

test('health: the probes only READ (the spec\'s check wrote to the cache on every ping)', async () => {
    const written = [];
    const env = makeEnv({ extra: { CACHE: { get: async () => null, put: async (...a) => { written.push(a); } }, REPORTS: { head: async () => null, put: async (...a) => { written.push(a); } } } });
    await api(env, 'health', 'GET', {});
    assert.deepEqual(written, []);
});

test('health: an optional service that fails makes it "degraded" but still 200, and the reason is never shown', async () => {
    const s = services({ fail: ['kv', 'vec'] });
    const env = makeEnv({ ai: s.AI, extra: s.extra });
    const r = await api(env, 'health', 'GET', {});
    assert.equal(r.status, 200, 'the app still serves, so a monitor that pages on 503 stays quiet');
    assert.equal(r.body.ok, true);
    assert.equal(r.body.status, 'degraded');
    assert.deepEqual([r.body.checks.cache, r.body.checks.search, r.body.checks.storage], ['fail', 'fail', 'ok']);
    assert.ok(!JSON.stringify(r.body).includes('9f3a'), 'internal error text stays internal');
});

test('health: a required failure is "unhealthy" and 503', async () => {
    const env = makeEnv({ extra: services().extra });
    env.sql.exec('ALTER TABLE audit_log DROP COLUMN user_agent');
    const r = await api(env, 'health', 'GET', {});
    assert.equal(r.status, 503);
    assert.equal(r.body.status, 'unhealthy');
    assert.equal(r.body.checks.schema, 'behind', 'a deploy that ran ahead of the audit migration is caught, not silently dropped');
    assert.equal(r.body.ok, false);
});

test('health: a service that hangs is a failure after the timeout, not a hung health check', async () => {
    const s = services({ hang: ['r2'] });
    const env = makeEnv({ extra: { ...s.extra, HEALTH_PROBE_MS: '30' } });
    const t0 = Date.now();
    const r = await api(env, 'health', 'GET', {});
    assert.ok(Date.now() - t0 < 1500, 'did not wait for the hung service');
    assert.equal(r.body.checks.storage, 'fail');
    assert.equal(r.body.status, 'degraded');
});

test('health: probes are reused for a few seconds, but configuration is read fresh', async () => {
    const s = services();
    const env = makeEnv({ extra: s.extra });
    await api(env, 'health', 'GET', {});
    await api(env, 'health', 'GET', {});
    await api(env, 'health', 'GET', {});
    assert.deepEqual([s.calls.kv, s.calls.r2, s.calls.vec], [1, 1, 1], 'a burst of requests costs one probe');
    env.MFA_ENCRYPTION_KEY = 'k'.repeat(40);
    assert.equal((await api(env, 'health', 'GET', {})).body.checks.mfa, 'configured', 'a changed setting is not hidden by the reuse');
});

test('health: the real AI check needs the scheduler\'s secret, and calls the small sentiment model, not a vision model', async () => {
    const s = services();
    const env = makeEnv({ ai: s.AI, extra: { ...s.extra, CRON_SECRET: SECRET } });
    const deep = await api(env, 'health', 'GET', { qs: '?deep=1', headers: { 'X-Cron-Secret': SECRET } });
    assert.equal(deep.body.checks.ai, 'ok');
    assert.equal(s.calls.ai, 1);
    assert.equal(s.calls.lastModel, '@cf/huggingface/distilbert-sst-2-int8');
    assert.equal(s.calls.lastInput.text, 'ok', 'a few characters, never an image');

    const wrong = await api(env, 'health', 'GET', { qs: '?deep=1', headers: { 'X-Cron-Secret': 'not-the-secret-not-the-secret' } });
    assert.equal(wrong.body.checks.ai, 'configured');
    assert.equal(s.calls.ai, 1, 'a wrong secret did not spend a model call');

    const down = services({ fail: ['ai'] });
    const env2 = makeEnv({ ai: down.AI, extra: { ...down.extra, CRON_SECRET: SECRET } });
    const bad = await api(env2, 'health', 'GET', { qs: '?deep=1', headers: { 'X-Cron-Secret': SECRET } });
    assert.equal(bad.body.checks.ai, 'fail');
    assert.equal(bad.body.status, 'degraded');
    assert.ok(!JSON.stringify(bad.body).includes('7c1'));
});

test('health: the status page knows the new check and the degraded state', () => {
    const js = fs.readFileSync(new URL('../public/status.js', import.meta.url), 'utf8');
    assert.match(js, /cache: 'Cache'/);
    assert.match(js, /degraded/);
});
