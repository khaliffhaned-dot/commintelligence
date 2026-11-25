import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

const PASS = 'correct-horse-battery';
const adminCookie = async (env) => (await api(env, 'auth/admin', 'POST', { body: { passcode: PASS } })).cookie;

const ask = (env, over = {}) => api(env, 'auth/waitlist', 'POST', { body: { email: 'pr@agency.com.my', role: 'PR agency', acceptTerms: true, ...over } });

test('waitlist: a visitor asks for early access without an account, and the answer never reveals who is already on the list', async () => {
    const env = makeEnv();
    const first = await ask(env), again = await ask(env);
    assert.equal(first.status, 200);
    assert.deepEqual(again.body, first.body);
    const rows = env.sql.prepare('SELECT email, role, consent_version FROM waitlist').all();
    assert.equal(rows.length, 1, 'one row per address');
    assert.deepEqual([rows[0].email, rows[0].role], ['pr@agency.com.my', 'PR agency']);
    assert.ok(rows[0].consent_version, 'the wording version is kept');
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0, 'no account is made');
});

test('waitlist: needs a real address, one of the listed roles and the privacy agreement', async () => {
    const env = makeEnv();
    assert.equal((await ask(env, { email: 'nope' })).status, 400);
    assert.equal((await ask(env, { email: 'x@prvail.local' })).status, 400);
    assert.equal((await ask(env, { role: 'Astronaut' })).status, 400);
    assert.equal((await ask(env, { acceptTerms: false })).status, 400);
    assert.equal((await ask(env, { acceptTerms: 'true' })).status, 400);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM waitlist').get().n, 0);
});

test('waitlist: one network cannot flood it', async () => {
    const env = makeEnv();
    let last;
    for (let i = 0; i < 10; i++) last = await api(env, 'auth/waitlist', 'POST', { headers: { 'CF-Connecting-IP': '203.0.113.9' }, body: { email: `p${i}@agency.com.my`, role: 'Consultant', acceptTerms: true } });
    assert.equal(last.status, 429);
    assert.ok(env.sql.prepare('SELECT COUNT(*) AS n FROM waitlist').get().n <= 8);
});

test('waitlist: only the site admin reads, marks or removes requests', async () => {
    const env = makeEnv({ extra: { ADMIN_PASSCODE: PASS } });
    await ask(env);
    const member = await signUp(env);
    assert.equal((await api(env, 'waitlist', 'GET')).status, 401);
    assert.notEqual((await api(env, 'waitlist', 'GET', { cookie: member.cookie })).status, 200, 'an organisation owner cannot see it');
    const admin = await adminCookie(env);
    const list = await api(env, 'waitlist', 'GET', { cookie: admin });
    assert.equal(list.status, 200);
    assert.equal(list.body.requests[0].email, 'pr@agency.com.my');
    const id = list.body.requests[0].id;
    assert.equal((await api(env, 'waitlist', 'PATCH', { cookie: admin, qs: '?id=' + id })).status, 200);
    assert.ok((await api(env, 'waitlist', 'GET', { cookie: admin })).body.requests[0].contactedAt);
    assert.equal((await api(env, 'waitlist', 'DELETE', { cookie: admin, qs: '?id=' + id })).status, 200);
    assert.equal((await api(env, 'waitlist', 'DELETE', { cookie: admin, qs: '?id=' + id })).status, 404);
});

test('waitlist: the site admin sees the requests in the Team view, with contacted and remove actions', async () => {
    const fs = await import('node:fs');
    const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.match(tsx, /async function renderAccessRequestsCard/);
    assert.match(tsx, /id="team-access"[^>]*><\/div><div id="team-trials"/, 'shown above the trial links, to the site admin only');
    assert.match(tsx, /fetch\('\/api\/waitlist'\)|apiFetch\('\/api\/waitlist'\)/);
    assert.match(tsx, /data-access-contacted/);
    assert.match(tsx, /data-access-remove/);
});

test('waitlist: with the bot check on, a request needs a token Cloudflare accepts; with it off nothing changes', async () => {
    const on = makeEnv({ extra: { TURNSTILE_SITE_KEY: 'k', TURNSTILE_SECRET: 's' } });
    assert.equal((await ask(on)).status, 400, 'no token');
    const real = globalThis.fetch;
    try {
        globalThis.fetch = async () => new Response(JSON.stringify({ success: true }), { headers: { 'Content-Type': 'application/json' } });
        assert.equal((await ask(on, { turnstile: 'good' })).status, 200);
        globalThis.fetch = async () => new Response(JSON.stringify({ success: false }), { headers: { 'Content-Type': 'application/json' } });
        assert.equal((await ask(on, { turnstile: 'bad', email: 'other@agency.com.my' })).status, 400, 'a rejected token');
    } finally { globalThis.fetch = real; }
    assert.equal((await ask(makeEnv())).status, 200, 'off by default');
    const tsx = (await import('node:fs')).readFileSync(new URL('../access.ts', import.meta.url), 'utf8');
    assert.match(tsx, /turnstile: botToken\(/, 'the page sends the token');
});

test('waitlist admin: each open request has a Create trial link button that makes a labelled link and offers copy, email and mark as contacted', async () => {
    const tsx = (await import('node:fs')).readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.match(tsx, /data-access-trial="\$\{escapeHtml\(r\.id\)\}" data-email=/);
    assert.match(tsx, /apiFetch\('\/api\/trials', \{ method: 'POST'.*label: email\.slice\(0, 70\)/);
    assert.match(tsx, /data-access-copy/);
    assert.match(tsx, /href="mailto:/);
    assert.match(tsx, /Shown once\. Only a hash of the link is kept\./);
});
