import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv } from './helpers.js';

test('health: public, healthy when the database and schema are ready, and reveals no customer data', async () => {
    const env = makeEnv();
    env.sql.prepare("INSERT INTO orgs (id, name, created_at) VALUES ('o1', 'Secret Client Agency', 1)").run();
    const r = await api(env, 'health', 'GET', {});
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.checks.database, 'ok');
    assert.equal(r.body.checks.schema, 'ok');
    assert.equal(r.body.checks.ai, 'missing', 'optional services are reported, not failed');
    assert.equal(r.body.checks.mfa, 'missing', 'two-step sign-in is reported as not configured without the key');
    env.MFA_ENCRYPTION_KEY = 'k'.repeat(40);
    assert.equal((await api(env, 'health', 'GET', {})).body.checks.mfa, 'configured');
    assert.ok(!JSON.stringify(r.body).includes('kkkk'), 'the key itself is never shown');
    assert.ok(!JSON.stringify(r.body).includes('Secret Client'), 'no tenant data in the response');
});

test('health: a database that is behind the code reports 503 instead of failing sign-ins later', async () => {
    const env = makeEnv();
    env.sql.exec('ALTER TABLE orgs DROP COLUMN plan');
    const r = await api(env, 'health', 'GET', {});
    assert.equal(r.status, 503);
    assert.equal(r.body.checks.schema, 'behind');
});

test('health: other API routes still require a session', async () => {
    const env = makeEnv();
    assert.equal((await api(env, 'plan', 'GET', {})).status, 401);
});
