import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

const PASS = 'correct-horse-battery';
const MAIL = { MAIL_RELAY_URL: 'https://mailer.example.com/send', MAIL_RELAY_SECRET: 'relay-secret', EMAIL_FROM: 'welcome@prvail.my' };

async function setup(extra = {}) {
    const env = makeEnv({ extra: { ADMIN_PASSCODE: PASS, ...MAIL, ...extra } });
    const admin = await api(env, 'auth/admin', 'POST', { body: { passcode: PASS } });
    assert.equal(admin.status, 200);
    return { env, admin: admin.cookie };
}
const ask = (env, email) => api(env, 'auth/waitlist', 'POST', { body: { email, role: 'PR agency', acceptTerms: true } });
const rowOf = (env, email) => env.sql.prepare('SELECT id, contacted_at AS contactedAt FROM waitlist WHERE email = ?').get(email);
const invites = (env) => env.sql.prepare('SELECT COUNT(*) AS n FROM trial_invites').get().n;

/** Captures what the app POSTs to the mail relay. */
function relay(result = { ok: true, status: 200 }) {
    const calls = [];
    const real = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
        calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
        return new Response(JSON.stringify(result.ok ? { ok: true } : { error: 'refused' }), { status: result.status, headers: { 'Content-Type': 'application/json' } });
    };
    return { calls, restore: () => { globalThis.fetch = real; } };
}

test('invite blast: refuses without outbound email, and is site-admin only', async () => {
    const { env, admin } = await setup({ MAIL_RELAY_URL: '', MAIL_RELAY_SECRET: '', EMAIL_FROM: '' });
    await ask(env, 'no-mail@example.com');
    const id = rowOf(env, 'no-mail@example.com').id;
    assert.equal((await api(env, 'waitlist', 'POST', { cookie: admin, body: { id } })).status, 503);
    const owner = await signUp(env, { orgName: 'Ordinary Agency' });
    assert.equal((await api(env, 'waitlist', 'POST', { cookie: owner.cookie, body: { id } })).status, 403);
    assert.equal((await api(env, 'waitlist', 'POST', { body: { id } })).status, 401);
});

test('invite blast: emails a personal trial link and marks contacted only when the mail went', async () => {
    const { env, admin } = await setup();
    await ask(env, 'tester@example.com');
    const id = rowOf(env, 'tester@example.com').id;
    const r = relay();
    try {
        const res = await api(env, 'waitlist', 'POST', { cookie: admin, body: { id } });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.sent, ['tester@example.com']);
        assert.deepEqual(res.body.failed, []);
    } finally { r.restore(); }
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0].url, MAIL.MAIL_RELAY_URL);
    assert.equal(r.calls[0].headers['X-Mailer-Secret'], MAIL.MAIL_RELAY_SECRET);
    assert.equal(r.calls[0].body.to, 'tester@example.com');
    assert.match(r.calls[0].body.html, /\/\?trial=T-PRVAIL-/);
    assert.ok(rowOf(env, 'tester@example.com').contactedAt, 'marked contacted');
    assert.equal(invites(env), 1);
    assert.equal(env.sql.prepare('SELECT label FROM trial_invites').get().label, 'tester@example.com');
});

test('invite blast: a failed send leaves the person waiting and deletes the orphan link', async () => {
    const { env, admin } = await setup();
    await ask(env, 'bounce@example.com');
    const id = rowOf(env, 'bounce@example.com').id;
    const r = relay({ ok: false, status: 500 });
    try {
        const res = await api(env, 'waitlist', 'POST', { cookie: admin, body: { id } });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.sent, []);
        assert.equal(res.body.failed[0].reason, 'refused', 'the relay\'s own error code is reported, not a generic one');
    } finally { r.restore(); }
    assert.equal(rowOf(env, 'bounce@example.com').contactedAt, null, 'still waiting');
    assert.equal(invites(env), 0, 'the link whose mail failed is gone');
});

test('invite blast: bulk takes the oldest waiting first, capped at ten', async () => {
    const { env, admin } = await setup();
    for (const e of ['a@x.co', 'b@x.co', 'c@x.co']) await ask(env, e);
    assert.equal((await api(env, 'waitlist', 'POST', { cookie: admin, body: { count: 11 } })).status, 400);
    const r = relay();
    try {
        const res = await api(env, 'waitlist', 'POST', { cookie: admin, body: { count: 2 } });
        assert.equal(res.status, 200);
        assert.deepEqual(res.body.sent, ['a@x.co', 'b@x.co']);
    } finally { r.restore(); }
    assert.ok(rowOf(env, 'a@x.co').contactedAt && rowOf(env, 'b@x.co').contactedAt);
    assert.equal(rowOf(env, 'c@x.co').contactedAt, null, 'the third is untouched');
    assert.equal((await api(env, 'waitlist', 'POST', { cookie: admin, body: { count: 2 } })).status, 200);
});
