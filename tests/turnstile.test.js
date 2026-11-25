import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv } from './helpers.js';

const body = (over = {}) => ({ email: `u${Math.random().toString(36).slice(2, 8)}@example.com`, password: 'a-long-password-1', name: 'Tia', orgName: 'Bot Agency', acceptTerms: true, ...over });
const withFetch = async (reply, fn) => {
    const real = globalThis.fetch; const calls = [];
    globalThis.fetch = async (url, init) => { calls.push({ url: String(url), body: String(init && init.body) }); return new Response(JSON.stringify(reply), { headers: { 'Content-Type': 'application/json' } }); };
    try { return await fn(calls); } finally { globalThis.fetch = real; }
};

test('turnstile: off by default, so sign-up and the config endpoint behave as before', async () => {
    const env = makeEnv();
    assert.equal((await api(env, 'auth/config', 'GET')).body.turnstileSiteKey, null);
    assert.equal((await api(env, 'auth/signup', 'POST', { body: body() })).status, 200);
});

test('turnstile: when on, sign-up needs a token that Cloudflare accepts', async () => {
    const env = makeEnv({ extra: { TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET: 'sekret' } });
    const cfg = await api(env, 'auth/config', 'GET');
    assert.equal(cfg.body.turnstileSiteKey, 'site-key');
    assert.ok(!JSON.stringify(cfg.body).includes('sekret'), 'the secret never leaves the server');
    assert.equal((await api(env, 'auth/signup', 'POST', { body: body() })).status, 400, 'no token');
    await withFetch({ success: false }, async () => assert.equal((await api(env, 'auth/signup', 'POST', { body: body({ turnstile: 'bad' }) })).status, 400, 'rejected token'));
    await withFetch({ success: true }, async (calls) => {
        assert.equal((await api(env, 'auth/signup', 'POST', { body: body({ turnstile: 'good' }) })).status, 200);
        assert.ok(calls[0].url.includes('challenges.cloudflare.com/turnstile/v0/siteverify'));
        assert.ok(calls[0].body.includes('secret=sekret') && calls[0].body.includes('response=good'));
    });
});

test('turnstile: fails closed when Cloudflare cannot be reached', async () => {
    const env = makeEnv({ extra: { TURNSTILE_SITE_KEY: 'k', TURNSTILE_SECRET: 's' } });
    const real = globalThis.fetch; globalThis.fetch = async () => { throw new Error('down'); };
    try { assert.equal((await api(env, 'auth/signup', 'POST', { body: body({ turnstile: 'x' }) })).status, 400); } finally { globalThis.fetch = real; }
});
