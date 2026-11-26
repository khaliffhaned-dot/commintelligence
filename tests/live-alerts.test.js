import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, site } from './helpers.js';
import { tagItems } from '../functions/_lib/ingest.js';
import { buildEvents, coverageEvent, publishCoverage, processCoverageEvents, alertReason, producerReady, EVENT_TYPE, MAX_AGE_SECONDS } from '../functions/_lib/livealerts.js';
import { EVENTS } from '../functions/_lib/webhooks.js';
import { drainAlerts, decodeRecord, alertsConfigured, subscriptionId, _resetSubscriptionCache } from '../cron-worker/src/alerts.js';
import { jobFor, ALERTS_CRON, BACKUP_CRON } from '../cron-worker/src/jobs.js';

const NOW = () => Math.floor(Date.now() / 1000);
const KEY = 'k'.repeat(40);
const ON = { LIVE_ALERTS: 'on', MFA_ENCRYPTION_KEY: KEY };
const orgIdOf = (env, who) => env.sql.prepare('SELECT org_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = ?').get(who.email).org_id;
const alertsOf = (env, orgId) => env.sql.prepare('SELECT * FROM alerts WHERE org_id = ? ORDER BY created_at, rowid').all(orgId);
const alertMail = (env) => env.outbox.filter((m) => /^Live alert/.test(m.subject));
const ev = (over = {}) => ({ type: EVENT_TYPE, v: 1, id: 'a1', url: 'https://news.example/a1', title: 'Zorblax Holdings hit by data breach', source: 'Daily', published_at: NOW() - 60, sentiment: 'Negative', sector: 'Technology', risk: 'none', risk_conf: 0, ...over });

/** A fake K2 binding that records what was sent. */
const fakeStream = (answer = { success: true }) => { const sent = []; return { sent, send: async (records) => { sent.push(...records); return typeof answer === 'function' ? answer(sent.length) : answer; } }; };
const decode = (rec) => JSON.parse(new TextDecoder().decode(rec.content));

/** AI that tags every headline with the given sentiment. */
const makeAi = (sentiment = 'Negative', risk = 'none', conf = 0) => ({ run: async (_model, input) => {
    const n = (input.messages[1].content.match(/^\d+\. /gm) || []).length;
    return { response: JSON.stringify({ results: Array.from({ length: n }, (_, i) => ({ i, sector: 'Banking & Finance', sentiment, audience: 'Business & Industry', risk, risk_confidence: conf })) }) };
} });

async function orgWithClient(env, name, clientName, extra = {}) {
    const owner = await signUp(env, { orgName: name });
    env.sql.prepare('UPDATE users SET email_verified_at = ? WHERE email = ?').run(NOW(), owner.email); // alert emails go to verified owners only
    const r = await api(env, 'clients', 'POST', { cookie: owner.cookie, body: site(clientName, extra) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return { owner, orgId: orgIdOf(env, owner) };
}

// ---- producer ----

test('producer: one compact event per tagged article, with exactly the agreed fields', () => {
    const rows = [
        { id: 'x1', title: 'Headline one', url: 'https://n/x1', source: 'S', published_at: 100, sentiment: 'Negative', sector: 'Banking & Finance', risk: 'scam', risk_conf: 80, audience: 'ignored' },
        { id: 'x1', title: 'Duplicate of x1', url: 'https://n/x1' },
        { id: 'x2', title: '' },
        { id: '', title: 'no id' },
    ];
    const events = buildEvents(rows);
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], { type: EVENT_TYPE, v: 1, id: 'x1', url: 'https://n/x1', title: 'Headline one', source: 'S', published_at: 100, sentiment: 'Negative', sector: 'Banking & Finance', risk: 'scam', risk_conf: 80 });
    assert.equal(coverageEvent({ id: 'y', title: 'z'.repeat(400) }).title.length, 300, 'headlines are capped');
});

test('producer: does nothing with the flag off, or with the flag on but no stream configured', async () => {
    const stream = fakeStream();
    assert.equal(producerReady({ COVERAGE_STREAM: stream }), false);
    assert.deepEqual(await publishCoverage({ COVERAGE_STREAM: stream }, [{ id: 'a', title: 'A' }]), { published: 0, skipped: 'off' });
    assert.deepEqual(await publishCoverage({ LIVE_ALERTS: 'on' }, [{ id: 'a', title: 'A' }]), { published: 0, skipped: 'off' });
    assert.equal(stream.sent.length, 0);
});

test('producer: through the binding, records are bytes with an event-type header; a retryable failure is tried once more; nothing throws', async () => {
    const stream = fakeStream();
    const r = await publishCoverage({ LIVE_ALERTS: 'on', COVERAGE_STREAM: stream }, [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }]);
    assert.deepEqual(r, { published: 2 });
    assert.ok(stream.sent[0].content instanceof Uint8Array);
    assert.equal(stream.sent[0].headers['event-type'], EVENT_TYPE);
    assert.deepEqual(stream.sent.map(decode).map((e) => e.id), ['a', 'b']);

    let calls = 0;
    const flaky = { send: async () => (++calls === 1 ? { success: false, error: { retryable: true, message: 'busy' } } : { success: true }) };
    assert.deepEqual(await publishCoverage({ LIVE_ALERTS: 'on', COVERAGE_STREAM: flaky }, [{ id: 'a', title: 'A' }]), { published: 1 });
    assert.equal(calls, 2);

    const broken = { send: async () => ({ success: false, error: { retryable: false, message: 'nope' } }) };
    const b = await publishCoverage({ LIVE_ALERTS: 'on', COVERAGE_STREAM: broken }, [{ id: 'a', title: 'A' }]);
    assert.equal(b.published, 0);
    assert.match(b.error, /nope/);
});

test('producer: over HTTP (what a Pages Function uses), base64 records to /produce with the bearer token', async () => {
    const calls = [];
    const fetchFn = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200 }; };
    const env = { LIVE_ALERTS: 'on', K2_PRODUCE_URL: 'https://abc.k2.cloudflarestorage.com', K2_PRODUCE_TOKEN: 'tok' };
    assert.deepEqual(await publishCoverage(env, [{ id: 'a', title: 'Ünïcode headline' }], { fetchFn }), { published: 1 });
    assert.equal(calls[0].url, 'https://abc.k2.cloudflarestorage.com/produce');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
    const rec = JSON.parse(calls[0].init.body).records[0];
    assert.equal(decodeRecord(rec).title, 'Ünïcode headline', 'the consumer decodes what the producer encodes');
});

test('producer: tagItems publishes what it just tagged (with its tags) when the flag is on, and nothing when it is off', async () => {
    for (const flag of ['on', undefined]) {
        const stream = fakeStream();
        const env = makeEnv({ ai: makeAi('Negative', 'scam', 90), extra: { LIVE_ALERTS: flag, COVERAGE_STREAM: stream } });
        env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES ('t1','Zorblax Holdings fined','https://n/t1','Daily',?,?,0)").run(NOW(), NOW());
        const r = await tagItems(env, { ids: ['t1'] });
        assert.equal(r.tagged, 1);
        if (flag === 'on') {
            assert.equal(stream.sent.length, 1);
            assert.deepEqual((({ id, url, source, sentiment, sector, risk, risk_conf }) => ({ id, url, source, sentiment, sector, risk, risk_conf }))(decode(stream.sent[0])),
                { id: 't1', url: 'https://n/t1', source: 'Daily', sentiment: 'Negative', sector: 'Banking & Finance', risk: 'scam', risk_conf: 90 });
        } else assert.equal(stream.sent.length, 0, 'flag off: nothing is published');
    }
});

// ---- consumer ----

test('consumer: alerts only the organisation whose client the headline names, and only for Negative or risky coverage', async () => {
    const env = makeEnv({ email: true, extra: ON });
    const a = await orgWithClient(env, 'Agency A', 'Zorblax Holdings');
    const b = await orgWithClient(env, 'Agency B', 'Quillfeather Bank');
    const r = await processCoverageEvents(env, [ev(), ev({ id: 'a2', title: 'Zorblax Holdings opens new plant', sentiment: 'Positive' }), ev({ id: 'a3', title: 'Weather turns wet', sentiment: 'Negative' })]);
    assert.equal(r.created, 1);
    const rows = alertsOf(env, a.orgId);
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].item_id, rows[0].client_name, rows[0].reason], ['a1', 'Zorblax Holdings', 'negative']);
    assert.equal(alertsOf(env, b.orgId).length, 0, 'the other organisation gets nothing');
    assert.equal(r.emails, 1, 'the owner is emailed');
    assert.equal(alertMail(env)[0].to, a.owner.email);
    assert.match(alertMail(env)[0].text, /Zorblax Holdings hit by data breach/);
    assert.equal(alertsOf(env, a.orgId)[0].emailed, 1);

    // The organisation's dashboard sees it; the other organisation's does not.
    const seen = await api(env, 'alerts', 'GET', { cookie: a.owner.cookie });
    assert.deepEqual([seen.status, seen.body.enabled, seen.body.alerts.length, seen.body.alerts[0].client.name], [200, true, 1, 'Zorblax Holdings']);
    const other = await api(env, 'alerts', 'GET', { cookie: b.owner.cookie });
    assert.equal(other.body.alerts.length, 0);
});

test('consumer: a risk flag alerts only at or above the organisation\'s own threshold; old articles never alert', async () => {
    const env = makeEnv({ extra: ON });
    const a = await orgWithClient(env, 'Agency A', 'Zorblax Holdings');
    assert.equal(alertReason(ev({ sentiment: 'Neutral', risk: 'scam', risk_conf: 59 }), 60), null);
    assert.equal(alertReason(ev({ sentiment: 'Neutral', risk: 'scam', risk_conf: 60 }), 60), 'risk');
    assert.equal(alertReason(ev({ risk: 'scam', risk_conf: 90 }), 60), 'negative+risk');
    await processCoverageEvents(env, [ev({ id: 'low', sentiment: 'Neutral', risk: 'scam', risk_conf: 40 }), ev({ id: 'high', sentiment: 'Neutral', risk: 'impersonation', risk_conf: 85 })]);
    assert.deepEqual(alertsOf(env, a.orgId).map((x) => [x.item_id, x.reason]), [['high', 'risk']]);
    env.sql.prepare('UPDATE orgs SET risk_min_conf = 30 WHERE id = ?').run(a.orgId);
    await processCoverageEvents(env, [ev({ id: 'low', sentiment: 'Neutral', risk: 'scam', risk_conf: 40 })]);
    assert.equal(alertsOf(env, a.orgId).length, 2, 'a lower threshold lets the weaker flag through');
    const old = await processCoverageEvents(env, [ev({ id: 'old', published_at: NOW() - MAX_AGE_SECONDS - 60 })]);
    assert.equal(old.alertable, 0);
});

test('consumer: idempotent: a redelivered event creates no second alert, webhook or email', async () => {
    const env = makeEnv({ email: true, extra: ON });
    const a = await orgWithClient(env, 'Agency A', 'Zorblax Holdings');
    const hook = await api(env, 'webhooks', 'POST', { cookie: a.owner.cookie, body: { url: 'https://hooks.receiver-test.com/x', events: ['live.alert'] } });
    assert.equal(hook.status, 200, JSON.stringify(hook.body));
    const calls = [];
    const fetchFn = async (url, init) => { calls.push({ url, body: init.body }); return { status: 200, ok: true }; };
    const first = await processCoverageEvents(env, [ev(), ev()], { fetchFn });
    const again = await processCoverageEvents(env, [ev()], { fetchFn });
    assert.deepEqual([first.created, first.duplicates, again.created, again.duplicates], [1, 1, 0, 1]);
    assert.equal(alertsOf(env, a.orgId).length, 1);
    assert.equal(calls.length, 1, 'one webhook delivery');
    const body = JSON.parse(calls[0].body);
    assert.equal(body.event, 'live.alert');
    assert.deepEqual([body.data.client.name, body.data.article.id, body.data.reason], ['Zorblax Holdings', 'a1', 'negative']);
    assert.equal(alertMail(env).length, 1, 'one email');
    assert.equal(alertsOf(env, a.orgId)[0].webhooks, 1);
    assert.ok(EVENTS.includes('live.alert'));
});

test('consumer: does nothing with the flag off (library, cron endpoint and dashboard list)', async () => {
    const env = makeEnv({ email: true, extra: { MFA_ENCRYPTION_KEY: KEY } });
    const a = await orgWithClient(env, 'Agency A', 'Zorblax Holdings');
    const r = await processCoverageEvents(env, [ev()]);
    assert.equal(r.skipped, 'off');
    assert.equal(alertsOf(env, a.orgId).length, 0);
    assert.equal(alertMail(env).length, 0);
    const list = await api(env, 'alerts', 'GET', { cookie: a.owner.cookie });
    assert.deepEqual(list.body, { enabled: false, alerts: [] });
});

test('cron endpoint: needs the cron secret, validates its input, and records alerts', async () => {
    const env = makeEnv({ extra: { ...ON, CRON_SECRET: 'x-cron-secret-for-tests-only-0123' } });
    const a = await orgWithClient(env, 'Agency A', 'Zorblax Holdings');
    const denied = await api(env, 'cron/alerts', 'POST', { body: { events: [ev()] } });
    assert.equal(denied.status, 404);
    const bad = await api(env, 'cron/alerts', 'POST', { body: { nope: 1 }, headers: { 'X-Cron-Secret': 'x-cron-secret-for-tests-only-0123' } });
    assert.equal(bad.status, 400);
    const ok = await api(env, 'cron/alerts', 'POST', { body: { events: [ev(), { junk: true }] }, headers: { 'X-Cron-Secret': 'x-cron-secret-for-tests-only-0123' } });
    assert.deepEqual([ok.status, ok.body.events, ok.body.created], [200, 1, 1]);
    assert.equal(alertsOf(env, a.orgId).length, 1);
});

test('the alerts table is exported and deleted with the organisation', async () => {
    const { ORG_TABLES } = await import('../functions/_lib/orgdata.js');
    assert.ok(ORG_TABLES.some((t) => t.table === 'alerts'));
});

// ---- the cron-worker side ----

const k2Env = { LIVE_ALERTS: 'on', K2_ENDPOINT: 'https://abc.k2.cloudflarestorage.com', K2_SUBSCRIPTION_ID: 'sub1', K2_CONSUME_TOKEN: 'ct', APP_URL: 'https://app.example.com', CRON_SECRET: 's' };
const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64');
function fakeK2(batches, appStatus = 200) {
    const calls = [];
    const fetchFn = async (url, init) => {
        calls.push({ url, body: init.body ? JSON.parse(init.body) : null, headers: init.headers });
        if (url.endsWith('/consume')) {
            const b = batches.shift();
            return new Response(JSON.stringify({ result: b ? { batch_id: b.id, leased_until_ms: 0, records: b.records } : { batch_id: null, records: [] } }), { status: 200 });
        }
        if (url.startsWith('https://app.example.com')) return new Response(JSON.stringify({ ok: true, created: 1 }), { status: appStatus });
        return new Response('{}', { status: 200 }); // ack / nack
    };
    fetchFn.calls = calls;
    return fetchFn;
}

test('worker: drains batches, forwards decoded events to the app, and acks only after the app said yes', async () => {
    const f = fakeK2([{ id: 'b1', records: [{ content: b64(ev()), timestamp_ms: 1 }, { content: 'not-base64-json' }] }]);
    const r = await drainAlerts(k2Env, { fetchFn: f });
    assert.deepEqual([r.batches, r.records, r.acked, r.nacked, r.alerts], [1, 2, 1, 0, 1]);
    const urls = f.calls.map((c) => c.url);
    assert.deepEqual(urls, ['https://abc.k2.cloudflarestorage.com/subscriptions/sub1/consume', 'https://app.example.com/api/cron/alerts', 'https://abc.k2.cloudflarestorage.com/subscriptions/sub1/batches/b1/ack', 'https://abc.k2.cloudflarestorage.com/subscriptions/sub1/consume']);
    assert.equal(f.calls[0].headers.Authorization, 'Bearer ct');
    assert.equal(f.calls[1].headers['X-Cron-Secret'], 's');
    assert.deepEqual(f.calls[1].body.events.map((e) => e.id), ['a1'], 'the unreadable record is dropped');
});

test('worker: a failing app call releases the batch (nack) for redelivery; off means no calls at all', async () => {
    const f = fakeK2([{ id: 'b1', records: [{ content: b64(ev()) }] }], 500);
    const r = await drainAlerts(k2Env, { fetchFn: f });
    assert.deepEqual([r.acked, r.nacked], [0, 1]);
    assert.ok(f.calls.some((c) => c.url.endsWith('/batches/b1/nack')));
    const none = fakeK2([]);
    assert.deepEqual(await drainAlerts({ ...k2Env, LIVE_ALERTS: undefined }, { fetchFn: none }), { skipped: 'off' });
    assert.equal(none.calls.length, 0);
    assert.equal(alertsConfigured({ ...k2Env, K2_CONSUME_TOKEN: '' }), false);
});

test('worker: the one-minute trigger is the alerts job, and the existing triggers are unchanged', () => {
    assert.equal(jobFor({ cron: ALERTS_CRON }), 'alerts');
    assert.equal(jobFor({ cron: BACKUP_CRON }), 'backup');
    assert.equal(jobFor({ cron: '*/30 * * * *' }), 'news');
});

test('consumer: without K2_SUBSCRIPTION_ID the subscription is created by name once (start at latest) and reused', async () => {
    _resetSubscriptionCache();
    const env = { ...k2Env }; delete env.K2_SUBSCRIPTION_ID;
    const calls = [];
    const f = async (url, init) => {
        calls.push([url, JSON.parse(init.body || '{}')]);
        if (url.endsWith('/subscriptions')) return new Response(JSON.stringify({ result: { id: 'sub-by-name' } }), { status: 200 });
        return new Response(JSON.stringify({ result: null }), { status: 200 }); // nothing to consume
    };
    assert.equal(alertsConfigured(env), true, 'an id is no longer required');
    assert.equal(await subscriptionId(env, f), 'sub-by-name');
    assert.deepEqual(calls[0], ['https://abc.k2.cloudflarestorage.com/subscriptions', { name: 'prvail_alerts', start_at: { type: 'latest' } }]);
    await drainAlerts(env, { fetchFn: f });
    assert.equal(calls.filter(([u]) => u.endsWith('/subscriptions')).length, 1, 'created once, then reused');
    assert.ok(calls.some(([u]) => u.includes('/subscriptions/sub-by-name/consume')));
    _resetSubscriptionCache();
    const refused = await drainAlerts(env, { fetchFn: async () => new Response('no', { status: 403 }) });
    assert.equal(refused.skipped, 'no-subscription');
});
