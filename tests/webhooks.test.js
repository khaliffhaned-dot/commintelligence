import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, site } from './helpers.js';
import { sha256 } from '../functions/_lib/intel.js';
import { decryptSecret } from '../functions/_lib/totp.js';
import { EVENTS, MAX_ATTEMPTS, emit, retryDue, runWebhookJobs, sign, validateWebhookUrl } from '../functions/_lib/webhooks.js';
import { onRequestPost as snapshotPost } from '../functions/api/snapshots.js';

const NOW = () => Math.floor(Date.now() / 1000);
const KEY = 'k'.repeat(40);
const URL1 = 'https://hooks.receiver-test.com/prvail';
const mk = () => makeEnv({ extra: { MFA_ENCRYPTION_KEY: KEY } });

/** A fetch that records every call and answers as told: a status, a function, or 'down' for a network failure. */
function receiver(answer = 200) {
    const calls = [];
    const fn = async (url, init) => {
        calls.push({ url, init, body: init.body, headers: init.headers });
        const a = typeof answer === 'function' ? answer(calls.length) : answer;
        if (a === 'down') throw new TypeError('network down');
        return { status: a, ok: a >= 200 && a < 300 };
    };
    fn.calls = calls;
    return fn;
}

async function create(env, who, events = EVENTS, url = URL1) {
    const r = await api(env, 'webhooks', 'POST', { cookie: who.cookie, body: { url, events } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body;
}
const deliveries = (env, id) => env.sql.prepare('SELECT * FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at, rowid').all(id);
const orgIdOf = (env, who) => env.sql.prepare('SELECT org_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = ?').get(who.email).org_id;
async function addMember(env, orgId, role) {
    const id = crypto.randomUUID(), token = 'tok-' + id;
    env.sql.prepare('INSERT INTO users (id, email, name, password_hash, salt, created_at, email_verified_at) VALUES (?,?,?,?,?,?,?)').run(id, `${id.slice(0, 6)}@example.com`, 'M', 'x', 'y', NOW(), NOW());
    env.sql.prepare('INSERT INTO memberships (user_id, org_id, role) VALUES (?,?,?)').run(id, orgId, role);
    env.sql.prepare('INSERT INTO sessions (token_hash, user_id, org_id, created_at, expires_at, last_used_at) VALUES (?,?,?,?,?,?)').run(await sha256(token), id, orgId, NOW(), NOW() + 99999, NOW());
    return { cookie: 'session=' + token };
}

// ---- addresses and events ----

test('webhook addresses: only public https websites', () => {
    assert.equal(validateWebhookUrl('https://hooks.receiver-test.com/prvail#x').url, 'https://hooks.receiver-test.com/prvail');
    for (const bad of ['http://hooks.receiver-test.com/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://10.0.0.5/x', 'https://[::1]/x', 'https://intranet/x', 'https://a.local/x',
        'https://user:pw@hooks.receiver-test.com/x', 'https://hooks.receiver-test.com:8443/x', 'ftp://hooks.receiver-test.com', 'javascript:alert(1)', '', null, 42, 'https://' + 'a'.repeat(600) + '.example/']) {
        assert.ok(validateWebhookUrl(bad).error, `accepted ${String(bad).slice(0, 40)}`);
    }
});

// ---- registering, listing, deleting ----

test('register, list, test and delete: the secret is shown once, stored encrypted, and the owner is audited', async () => {
    const env = mk(), owner = await signUp(env);
    const made = await create(env, owner, ['ai_detected', 'report.ready']);
    assert.match(made.secret, /^whsec_[0-9a-f]{64}$/);
    const stored = env.sql.prepare('SELECT * FROM webhooks WHERE id = ?').get(made.id);
    assert.ok(!stored.secret_enc.includes(made.secret), 'the secret is not stored in the clear');
    assert.equal(await decryptSecret(env, stored.secret_enc), made.secret, 'but it can be recovered with the key, to sign deliveries');

    const list = await api(env, 'webhooks', 'GET', { cookie: owner.cookie });
    assert.equal(list.body.webhooks.length, 1);
    assert.deepEqual(list.body.webhooks[0].events, ['ai_detected', 'report.ready']);
    assert.ok(!JSON.stringify(list.body).includes(made.secret) && !JSON.stringify(list.body).includes('secret_enc'), 'the list never contains the secret');
    assert.equal(list.body.webhooks[0].circuit, 'closed');

    const f = receiver(200); const real = globalThis.fetch; globalThis.fetch = f;
    try {
        const t = await api(env, 'webhooks', 'POST', { cookie: owner.cookie, qs: `?id=${made.id}&test=1` });
        assert.deepEqual([t.body.ok, t.body.result, t.body.httpStatus], [true, 'success', 200]);
        assert.equal(JSON.parse(f.calls[0].body).event, 'webhook.test');
    } finally { globalThis.fetch = real; }

    const one = await api(env, 'webhooks', 'GET', { cookie: owner.cookie, qs: `?id=${made.id}` });
    assert.equal(one.body.deliveries.length, 1);

    const del = await api(env, 'webhooks', 'DELETE', { cookie: owner.cookie, qs: `?id=${made.id}` });
    assert.equal(del.status, 200);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM webhooks').get().n, 0);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM webhook_deliveries').get().n, 0, 'its history goes with it');
    const actions = env.sql.prepare("SELECT action, detail FROM audit_log WHERE action LIKE 'webhook.%' ORDER BY created_at, rowid").all();
    assert.deepEqual(actions.map((a) => a.action), ['webhook.create', 'webhook.delete']);
    assert.ok(!JSON.stringify(actions).includes(made.secret), 'the audit log never holds the secret');
});

test('registering: validation, a limit, no duplicates, and nothing without an encryption key', async () => {
    const env = mk(), owner = await signUp(env);
    const bad = async (body) => (await api(env, 'webhooks', 'POST', { cookie: owner.cookie, body })).status;
    assert.equal(await bad({ url: 'http://x.example/a', events: ['report.ready'] }), 400);
    assert.equal(await bad({ url: URL1, events: [] }), 400);
    assert.equal(await bad({ url: URL1, events: ['made.up'] }), 400);
    assert.equal(await bad({ url: URL1 }), 400);
    await create(env, owner, ['report.ready']);
    assert.equal(await bad({ url: URL1, events: ['report.ready'] }), 409, 'the same address twice');
    for (let i = 1; i < 10; i++) await create(env, owner, ['report.ready'], `https://h${i}.receiver-test.com/x`);
    assert.equal(await bad({ url: 'https://extra.receiver-test.com/x', events: ['report.ready'] }), 400, 'at most 10');

    const bare = makeEnv(), o2 = await signUp(bare);
    const r = await api(bare, 'webhooks', 'POST', { cookie: o2.cookie, body: { url: URL1, events: ['report.ready'] } });
    assert.equal(r.status, 503, 'without MFA_ENCRYPTION_KEY a secret cannot be stored safely, so nothing is created');
    assert.equal(bare.sql.prepare('SELECT COUNT(*) AS n FROM webhooks').get().n, 0);
});

test('owners only; another organisation cannot see, change, test or delete a webhook', async () => {
    const env = mk(), a = await signUp(env, { orgName: 'Agency A' }), b = await signUp(env, { orgName: 'Agency B' });
    const made = await create(env, a);
    const member = await addMember(env, orgIdOf(env, a), 'member');
    for (const [method, qs, body] of [['GET', ''], ['POST', '', { url: 'https://z.receiver-test.com/x', events: ['report.ready'] }], ['PATCH', `?id=${made.id}`, { active: false }], ['DELETE', `?id=${made.id}`]]) {
        const r = await api(env, 'webhooks', method, { cookie: member.cookie, qs, body });
        assert.equal(r.status, 403, `${method} as a member`);
    }
    assert.equal((await api(env, 'webhooks', 'GET', { cookie: b.cookie })).body.webhooks.length, 0);
    for (const [method, qs, body] of [['GET', `?id=${made.id}`], ['PATCH', `?id=${made.id}`, { active: false }], ['DELETE', `?id=${made.id}`], ['POST', `?id=${made.id}&test=1`]]) {
        assert.equal((await api(env, 'webhooks', method, { cookie: b.cookie, qs, body })).status, 404, `${method} as another organisation`);
    }
    assert.equal(env.sql.prepare('SELECT active FROM webhooks WHERE id = ?').get(made.id).active, 1, 'untouched');
    assert.equal((await api(env, 'webhooks', 'GET', { qs: '' })).status, 401, 'signed-out');
});

// ---- delivery ----

test('a delivery is signed with the secret over the exact body, carries event headers, and does not follow redirects', async () => {
    const env = mk(), owner = await signUp(env), org = orgIdOf(env, owner);
    const made = await create(env, owner, ['report.ready']);
    const f = receiver(200), now = NOW();
    assert.equal(await emit(env, org, 'report.ready', { key: 'k' }, { fetchFn: f, now }), 1);
    assert.equal(f.calls.length, 1);
    const c = f.calls[0];
    assert.equal(c.url, URL1);
    assert.equal(c.init.method, 'POST');
    assert.equal(c.init.redirect, 'manual', 'a redirect could point somewhere internal');
    const expected = await sign(made.secret, now, c.body);
    assert.equal(c.headers['X-PRVAIL-Signature'], expected);
    assert.match(expected, /^t=\d+,v1=[0-9a-f]{64}$/);
    assert.notEqual(await sign(made.secret, now, c.body + ' '), expected, 'a changed body no longer matches');
    assert.notEqual(await sign('whsec_other', now, c.body), expected, 'another secret does not match');
    assert.equal(c.headers['X-PRVAIL-Event'], 'report.ready');
    const body = JSON.parse(c.body);
    assert.deepEqual([body.event, body.data.key], ['report.ready', 'k']);
    assert.equal(c.headers['X-PRVAIL-Delivery'], body.id);
    const row = deliveries(env, made.id)[0];
    assert.deepEqual([row.status, row.attempts, row.http_status], ['success', 1, 200]);
    assert.equal(env.sql.prepare('SELECT last_status FROM webhooks WHERE id = ?').get(made.id).last_status, 'success');
});

test('only webhooks that asked for an event, and only active ones of that organisation, are called', async () => {
    const env = mk(), a = await signUp(env, { orgName: 'Agency A' }), b = await signUp(env, { orgName: 'Agency B' });
    const wantsReport = await create(env, a, ['report.ready'], 'https://one.receiver-test.com/x');
    const wantsAi = await create(env, a, ['ai_detected'], 'https://two.receiver-test.com/x');
    const off = await create(env, a, ['report.ready'], 'https://three.receiver-test.com/x');
    await api(env, 'webhooks', 'PATCH', { cookie: a.cookie, qs: `?id=${off.id}`, body: { active: false } });
    await create(env, b, ['report.ready'], 'https://other-org.receiver-test.com/x');
    const f = receiver(200);
    assert.equal(await emit(env, orgIdOf(env, a), 'report.ready', {}, { fetchFn: f }), 1);
    assert.deepEqual(f.calls.map((c) => c.url), ['https://one.receiver-test.com/x']);
    assert.equal(deliveries(env, wantsAi.id).length + deliveries(env, off.id).length, 0);
    assert.equal(deliveries(env, wantsReport.id).length, 1);
    assert.equal(await emit(env, orgIdOf(env, a), 'not.an.event', {}, { fetchFn: f }), 0, 'unknown events are ignored');
});

test('retries: 1 minute, then 5 minutes, then it fails and is recorded; success on a later try stops the retries', async () => {
    const env = mk(), owner = await signUp(env), org = orgIdOf(env, owner);
    const made = await create(env, owner, ['report.ready']);
    const t0 = NOW();
    const f = receiver((n) => (n < 3 ? 500 : 200));
    await emit(env, org, 'report.ready', {}, { fetchFn: f, now: t0 });
    let d = deliveries(env, made.id)[0];
    assert.deepEqual([d.status, d.attempts, d.next_attempt_at], ['retrying', 1, t0 + 60]);
    assert.deepEqual(await retryDue(env, { fetchFn: f, now: t0 + 59 }), { due: 0, retried: 0, succeeded: 0 }, 'not before it is due');
    await retryDue(env, { fetchFn: f, now: t0 + 60 });
    d = deliveries(env, made.id)[0];
    assert.deepEqual([d.status, d.attempts, d.next_attempt_at], ['retrying', 2, t0 + 60 + 300]);
    const r = await retryDue(env, { fetchFn: f, now: t0 + 360 });
    d = deliveries(env, made.id)[0];
    assert.deepEqual([r.succeeded, d.status, d.attempts], [1, 'success', 3]);
    assert.equal(f.calls.length, 3);
    assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM failed_jobs WHERE queue = 'webhooks'").get().n, 0);

    const dead = receiver(503);
    await emit(env, org, 'report.ready', {}, { fetchFn: dead, now: t0 + 1000 });
    await retryDue(env, { fetchFn: dead, now: t0 + 1060 });
    await retryDue(env, { fetchFn: dead, now: t0 + 1360 });
    const last = deliveries(env, made.id)[1];
    assert.deepEqual([last.status, last.attempts, last.next_attempt_at, MAX_ATTEMPTS], ['failed', 3, null, 3]);
    assert.equal(dead.calls.length, 3, 'exactly three attempts');
    const fj = env.sql.prepare("SELECT * FROM failed_jobs WHERE queue = 'webhooks'").all();
    assert.equal(fj.length, 1, 'a give-up is visible in failed_jobs');
    assert.ok(!fj[0].payload.includes('data'), 'with ids, not the event data');
    assert.equal(env.sql.prepare('SELECT last_status FROM webhooks WHERE id = ?').get(made.id).last_status, 'failed');
});

test('a refusal (4xx) is not retried; a network failure and a timeout are', async () => {
    const env = mk(), owner = await signUp(env), org = orgIdOf(env, owner);
    const made = await create(env, owner, ['report.ready']);
    const t0 = NOW();
    await emit(env, org, 'report.ready', {}, { fetchFn: receiver(410), now: t0 });
    assert.deepEqual(deliveries(env, made.id).map((d) => [d.status, d.attempts]), [['failed', 1]], '410 will not change by asking again');
    await emit(env, org, 'report.ready', {}, { fetchFn: receiver('down'), now: t0 + 1 });
    assert.equal(deliveries(env, made.id)[1].status, 'retrying');
    await emit(env, org, 'report.ready', {}, { fetchFn: receiver(429), now: t0 + 2 });
    assert.equal(deliveries(env, made.id)[2].status, 'retrying', 'rate limits are worth another go');
    const slow = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    const prev = setTimeout; // a real 8s wait would slow the suite: make the abort fire at once
    globalThis.setTimeout = (fn) => prev(fn, 1);
    try { await emit(env, org, 'report.ready', {}, { fetchFn: slow, now: t0 + 3 }); } finally { globalThis.setTimeout = prev; }
    const d = deliveries(env, made.id)[3];
    assert.deepEqual([d.status, d.error], ['retrying', 'The receiver did not answer in time.']);
});

test('a failing address trips its circuit: further events are held back without calling it, and a limit stops retries after a day', async () => {
    const env = mk(), owner = await signUp(env), org = orgIdOf(env, owner);
    const made = await create(env, owner, ['report.ready']);
    const t0 = NOW();
    const dead = receiver(500);
    for (let i = 0; i < 5; i++) await emit(env, org, 'report.ready', {}, { fetchFn: dead, now: t0 + i });
    assert.equal(dead.calls.length, 5);
    assert.equal((await api(env, 'webhooks', 'GET', { cookie: owner.cookie })).body.webhooks[0].circuit, 'open');
    await emit(env, org, 'report.ready', {}, { fetchFn: dead, now: t0 + 6 });
    assert.equal(dead.calls.length, 5, 'the circuit is open: the receiver is not called');
    const held = deliveries(env, made.id)[5];
    assert.deepEqual([held.status, held.attempts], ['retrying', 0], 'a held-back delivery is not an attempt');
    assert.match(held.error, /held back/);
    await retryDue(env, { fetchFn: dead, now: t0 + 86400 + 100 });
    assert.equal(deliveries(env, made.id)[5].status, 'failed', 'given up on after a day');
    // Switching it back on closes the circuit.
    await api(env, 'webhooks', 'PATCH', { cookie: owner.cookie, qs: `?id=${made.id}`, body: { active: false } });
    await api(env, 'webhooks', 'PATCH', { cookie: owner.cookie, qs: `?id=${made.id}`, body: { active: true } });
    assert.equal((await api(env, 'webhooks', 'GET', { cookie: owner.cookie })).body.webhooks[0].circuit, 'closed');
});

test('removing or switching off a webhook ends its pending retries', async () => {
    const env = mk(), owner = await signUp(env), org = orgIdOf(env, owner);
    const made = await create(env, owner, ['report.ready']);
    const t0 = NOW();
    await emit(env, org, 'report.ready', {}, { fetchFn: receiver(500), now: t0 });
    await api(env, 'webhooks', 'PATCH', { cookie: owner.cookie, qs: `?id=${made.id}`, body: { active: false } });
    const f = receiver(200);
    await retryDue(env, { fetchFn: f, now: t0 + 61 });
    assert.equal(f.calls.length, 0);
    assert.equal(deliveries(env, made.id)[0].status, 'failed');
});

test('emit never throws, whatever goes wrong', async () => {
    const env = mk(), owner = await signUp(env), org = orgIdOf(env, owner);
    await create(env, owner, ['report.ready']);
    assert.equal(await emit(env, org, 'report.ready', {}, { fetchFn: () => { throw new Error('boom'); } }), 1);
    assert.equal(await emit({ ...env, DB: null }, org, 'report.ready', {}), 0);
    assert.equal(await emit(makeEnv(), org, 'report.ready', {}), 0, 'no key: nothing');
});

// ---- the events ----

test('report.ready is sent when a snapshot is saved, to that organisation only', async () => {
    const REPORTS = { put: async () => {}, list: async () => ({ objects: [], truncated: false }), get: async () => null };
    const env = makeEnv({ extra: { MFA_ENCRYPTION_KEY: KEY, REPORTS } });
    const a = await signUp(env, { orgName: 'Agency A' }), b = await signUp(env, { orgName: 'Agency B' });
    await create(env, a, ['report.ready']); await create(env, b, ['report.ready'], 'https://b.receiver-test.com/x');
    const f = receiver(200); const real = globalThis.fetch; globalThis.fetch = f;
    try {
        const r = await api(env, 'snapshots', 'POST', { cookie: a.cookie });
        assert.equal(r.status, 200, JSON.stringify(r.body));
    } finally { globalThis.fetch = real; }
    assert.deepEqual(f.calls.map((c) => c.url), [URL1]);
    const body = JSON.parse(f.calls[0].body);
    assert.equal(body.event, 'report.ready');
    assert.ok(body.data.key.startsWith(orgIdOf(env, a) + '/'));
});

const seedItem = (env, id, title, publishedAt, sentiment) => env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, sentiment, classified) VALUES (?,?,?,?,?,?,?,1)').run(id, title, 'https://news.example/' + id, 'Daily', publishedAt, publishedAt, sentiment);

test('article.matched: the first run only sets the starting point; later runs send new coverage of each client, once', async () => {
    const env = mk(), owner = await signUp(env), org = orgIdOf(env, owner);
    await api(env, 'clients', 'POST', { cookie: owner.cookie, body: site('Zorblax Holdings') });
    await create(env, owner, ['article.matched']);
    const t0 = NOW();
    seedItem(env, 'old', 'Zorblax Holdings wins award', t0 - 3600, 'Positive');
    const f = receiver(200);
    await runWebhookJobs(env, { fetchFn: f, now: t0 });
    assert.equal(f.calls.length, 0, 'nothing that already existed is sent');
    seedItem(env, 'n1', 'Zorblax Holdings opens new plant', t0 + 100, 'Positive');
    seedItem(env, 'n2', 'Unrelated story about weather', t0 + 110, 'Neutral');
    const r = await runWebhookJobs(env, { fetchFn: f, now: t0 + 600 });
    assert.equal(r.events.matched, 1);
    assert.equal(f.calls.length, 1);
    const body = JSON.parse(f.calls[0].body);
    assert.equal(body.event, 'article.matched');
    assert.deepEqual([body.data.client.name, body.data.count, body.data.articles.map((x) => x.id)], ['Zorblax Holdings', 1, ['n1']]);
    await runWebhookJobs(env, { fetchFn: f, now: t0 + 1200 });
    assert.equal(f.calls.length, 1, 'the same article is not sent twice');
});

test('sentiment.alert: a mostly-negative day for a client, at most once a day; daily.digest: one per day at 09:00 Malaysia time or later', async () => {
    const env = mk(), owner = await signUp(env), org = orgIdOf(env, owner);
    await api(env, 'clients', 'POST', { cookie: owner.cookie, body: site('Zorblax Holdings') });
    await create(env, owner, ['sentiment.alert', 'daily.digest']);
    const day = Math.floor(NOW() / 86400) * 86400;
    const t1 = day + 2 * 3600; // 02:00 UTC, past the digest hour
    for (let i = 0; i < 3; i++) seedItem(env, 'neg' + i, `Zorblax Holdings scandal part ${i}`, t1 - 600 - i, 'Negative');
    seedItem(env, 'pos', 'Zorblax Holdings gives to charity', t1 - 900, 'Positive');
    const f = receiver(200);
    const r = await runWebhookJobs(env, { fetchFn: f, now: t1 });
    assert.deepEqual([r.events.alerts, r.events.digests], [1, 1]);
    const byEvent = Object.fromEntries(f.calls.map((c) => { const b = JSON.parse(c.body); return [b.event, b.data]; }));
    assert.deepEqual([byEvent['sentiment.alert'].mentions, byEvent['sentiment.alert'].negative, byEvent['sentiment.alert'].negativeShare], [4, 3, 0.75]);
    assert.deepEqual(byEvent['daily.digest'].clients.map((c) => [c.client.name, c.mentions, c.negative, c.positive]), [['Zorblax Holdings', 4, 3, 1]]);
    await runWebhookJobs(env, { fetchFn: f, now: t1 + 1800 });
    assert.equal(f.calls.length, 2, 'neither is repeated the same day');
    const later = await runWebhookJobs(env, { fetchFn: f, now: t1 + 86400 + 60 });
    assert.equal(later.events.digests, 1, 'the next day brings the next digest');

    const env2 = mk(), o2 = await signUp(env2); await api(env2, 'clients', 'POST', { cookie: o2.cookie, body: site('Quiet Co') }); await create(env2, o2, ['daily.digest']);
    const early = await runWebhookJobs(env2, { fetchFn: receiver(200), now: day + 30 * 60 }); // 00:30 UTC: before 09:00 in Malaysia
    assert.equal(early.events.digests, 0, 'not before the digest hour');
});

test('only organisations that asked get data-driven events, and each only its own clients', async () => {
    const env = mk(), a = await signUp(env, { orgName: 'Agency A' }), b = await signUp(env, { orgName: 'Agency B' });
    await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Zorblax Holdings') });
    await api(env, 'clients', 'POST', { cookie: b.cookie, body: site('Quibble Foods') });
    await create(env, a, ['article.matched']); await create(env, b, ['article.matched'], 'https://b.receiver-test.com/x');
    const t0 = NOW(); const f = receiver(200);
    await runWebhookJobs(env, { fetchFn: f, now: t0 });
    seedItem(env, 'z', 'Zorblax Holdings expands', t0 + 5, 'Positive'); seedItem(env, 'q', 'Quibble Foods recalls snack', t0 + 6, 'Negative');
    await runWebhookJobs(env, { fetchFn: f, now: t0 + 600 });
    const sent = f.calls.map((c) => [c.url, JSON.parse(c.body).data.client.name]).sort();
    assert.deepEqual(sent, [['https://b.receiver-test.com/x', 'Quibble Foods'], [URL1, 'Zorblax Holdings']]);
});

test('ai_detected: a likely-AI or declared-AI picture is announced (verdict and file facts only); other verdicts are not', async () => {
    const detector = await import('../functions/_lib/detector.js');
    const env = mk(), owner = await signUp(env);
    await create(env, owner, ['ai_detected']);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new TextEncoder().encode('trainedAlgorithmicMedia')]);
    const send = async () => {
        const fd = new FormData(); fd.set('file', new File([png], 'a.png', { type: 'image/png' }));
        return api(env, 'detect', 'POST', { cookie: owner.cookie, formData: fd });
    };
    const f = receiver(200); const real = globalThis.fetch; globalThis.fetch = f;
    try {
        const r = await send();
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal(r.body.verdict, 'declared_ai');
    } finally { globalThis.fetch = real; }
    assert.equal(f.calls.length, 1);
    const body = JSON.parse(f.calls[0].body);
    assert.deepEqual([body.event, body.data.verdict, body.data.fileType], ['ai_detected', 'declared_ai', 'image/png']);
    assert.ok(!f.calls[0].body.includes('trainedAlgorithmicMedia'), 'no image content is sent');
    assert.equal(typeof detector.verdictFor, 'function');

    const plain = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const g = receiver(200); globalThis.fetch = g;
    try {
        const fd = new FormData(); fd.set('file', new File([plain], 'b.png', { type: 'image/png' }));
        const r = await api(env, 'detect', 'POST', { cookie: owner.cookie, formData: fd });
        assert.equal(r.status, 200);
        assert.notEqual(r.body.verdict, 'declared_ai');
    } finally { globalThis.fetch = real; }
    assert.equal(g.calls.length, 0, 'an unremarkable picture sends nothing');
});

// ---- housekeeping ----

test('webhooks and deliveries are erased with the organisation, exported without the secret, and old deliveries are cleaned up', async () => {
    const env = mk(), owner = await signUp(env), org = orgIdOf(env, owner);
    const made = await create(env, owner, ['report.ready']);
    await emit(env, org, 'report.ready', {}, { fetchFn: receiver(200) });
    const { collectOrgData, deleteOrg } = await import('../functions/_lib/orgdata.js');
    const exported = await collectOrgData(env, org);
    assert.equal(exported.webhooks.length, 1);
    assert.ok(!('secret_enc' in exported.webhooks[0]), 'the secret is not exported');
    assert.equal(exported.webhook_deliveries.length, 1);

    const { runRetention } = await import('../functions/_lib/retention.js');
    env.sql.prepare("UPDATE webhook_deliveries SET created_at = ?").run(NOW() - 31 * 86400);
    env.sql.prepare("INSERT INTO webhook_deliveries (id, webhook_id, org_id, event, payload, status, attempts, next_attempt_at, created_at) VALUES ('keep', ?, ?, 'report.ready', '{}', 'retrying', 1, ?, ?)").run(made.id, org, NOW() + 60, NOW() - 31 * 86400);
    const r = await runRetention(env);
    assert.equal(r.webhookDeliveries, 1);
    assert.deepEqual(env.sql.prepare('SELECT id FROM webhook_deliveries').all().map((x) => x.id), ['keep'], 'a delivery still waiting to be retried is never cleaned up');

    await deleteOrg(env, org);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM webhooks').get().n + env.sql.prepare('SELECT COUNT(*) AS n FROM webhook_deliveries').get().n, 0);
});

test('/api/v1/webhooks is the same route; the cron run reports on webhooks without ever failing collection', async () => {
    const { ROUTES } = await import('../functions/api/v1/_registry.js');
    assert.ok(ROUTES['/api/webhooks'] && ROUTES['/api/cron/webhooks'], 'both are in the version registry');
    const env = mk();
    const { onRequestPost } = await import('../functions/api/cron/webhooks.js');
    const res = await onRequestPost({ env });
    const out = await res.json();
    assert.equal(out.ok, true);
    assert.deepEqual(out.retries, { due: 0, retried: 0, succeeded: 0 });
});
