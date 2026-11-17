import test from 'node:test';
import assert from 'node:assert/strict';
import { runPullRounds } from '../cron-worker/src/rounds.js';

const makeStep = () => {
    const log = [];
    return { log, step: { do: async (name, cfg, fn) => { log.push(['do', name]); return (fn || cfg)(); }, sleep: async (name, d) => { log.push(['sleep', name, d]); } } };
};
const body = (news, social = {}) => ({ ok: true, news: { skipped: false, newItems: 0, tagged: 0, untaggedRemaining: 0, ...news }, social: { skipped: false, newPosts: 0, ...social }, pruned: true });
const respond = (list) => { let i = 0; const calls = []; const fetchFn = async (url, init) => { calls.push({ url, init }); const r = list[Math.min(i++, list.length - 1)]; return typeof r === 'function' ? r() : new Response(JSON.stringify(r), { status: 200 }); }; return { fetchFn, calls }; };
const ENV = { APP_URL: 'https://app.example.com/', CRON_SECRET: 's'.repeat(40) };

test('one round when nothing is left to tag; sends the secret and no cookies', async () => {
    const { step, log } = makeStep();
    const { fetchFn, calls } = respond([body({ newItems: 12, tagged: 12 })]);
    const r = await runPullRounds({ env: ENV, step, fetchFn });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://app.example.com/api/cron/pull', 'trailing slash handled');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers['X-Cron-Secret'], ENV.CRON_SECRET);
    assert.equal(calls[0].init.headers['X-Requested-With'], 'fetch');
    assert.deepEqual(r, { rounds: 1, newItems: 12, tagged: 12, newPosts: 0, untaggedRemaining: 0, skippedForCooldown: false });
    assert.deepEqual(log, [['do', 'pull-1']]);
});

test('works through a tagging backlog over several rounds, waiting out the cooldown between them', async () => {
    const { step, log } = makeStep();
    const { fetchFn, calls } = respond([body({ newItems: 80, tagged: 72, untaggedRemaining: 100 }), body({ tagged: 72, untaggedRemaining: 28 }, { newPosts: 3 }), body({ tagged: 28, untaggedRemaining: 0 })]);
    const r = await runPullRounds({ env: ENV, step, fetchFn });
    assert.equal(calls.length, 3);
    assert.deepEqual(log.map((l) => l.join(':')), ['do:pull-1', 'sleep:cooldown-1:70 seconds', 'do:pull-2', 'sleep:cooldown-2:70 seconds', 'do:pull-3']);
    assert.equal(r.tagged, 172);
    assert.equal(r.newPosts, 3);
    assert.equal(r.untaggedRemaining, 0);
});

test('stops at the round cap even if a backlog remains', async () => {
    const { step } = makeStep();
    const { fetchFn, calls } = respond([body({ tagged: 72, untaggedRemaining: 5000 })]);
    const r = await runPullRounds({ env: ENV, step, fetchFn, maxRounds: 3 });
    assert.equal(calls.length, 3);
    assert.equal(r.untaggedRemaining, 5000);
});

test('stops when another pull just ran (cooldown) instead of hammering the app', async () => {
    const { step } = makeStep();
    const { fetchFn, calls } = respond([body({ skipped: true, nextPullInSeconds: 42 })]);
    const r = await runPullRounds({ env: ENV, step, fetchFn });
    assert.equal(calls.length, 1);
    assert.equal(r.skippedForCooldown, true);
});

test('missing configuration fails immediately with a clear, non-retryable message', async () => {
    const { step } = makeStep();
    const fatal = (m) => Object.assign(new Error(m), { fatal: true });
    await assert.rejects(runPullRounds({ env: { APP_URL: 'https://x' }, step, fatal, fetchFn: async () => { throw new Error('must not be called'); } }), (e) => e.fatal && /CRON_SECRET/.test(e.message));
    await assert.rejects(runPullRounds({ env: { CRON_SECRET: 's'.repeat(40) }, step, fatal }), (e) => e.fatal && /APP_URL/.test(e.message));
});

test('a refused secret is fatal (retrying cannot help); server errors and network failures are retried by the step', async () => {
    const fatal = (m) => Object.assign(new Error(m), { fatal: true });
    for (const status of [404, 401, 403]) {
        const { step } = makeStep();
        const { fetchFn } = respond([() => new Response('{}', { status })]);
        await assert.rejects(runPullRounds({ env: ENV, step, fatal, fetchFn }), (e) => e.fatal && new RegExp(String(status)).test(e.message) && /CRON_SECRET/.test(e.message), `HTTP ${status}`);
    }
    for (const make of [() => new Response('oops', { status: 502 }), () => { throw new TypeError('fetch failed'); }, () => new Response('not json', { status: 200 })]) {
        const { step } = makeStep();
        const { fetchFn } = respond([make]);
        await assert.rejects(runPullRounds({ env: ENV, step, fatal, fetchFn }), (e) => !e.fatal, 'retryable');
    }
});

test('a pull that reports its own error is surfaced (and retried)', async () => {
    const { step } = makeStep();
    const { fetchFn } = respond([{ ok: false, news: { error: 'Missing D1 (DB) or Workers AI (AI) binding.' }, social: { skipped: false } }]);
    await assert.rejects(runPullRounds({ env: ENV, step, fetchFn }), /Missing D1/);
});

test('the scheduled-run endpoint reports what the workflow needs to keep going', async () => {
    const { makeEnv, api } = await import('./helpers.js');
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('<rss><channel></channel></rss>');
    try {
        const env = makeEnv({ ai: { run: async () => ({ response: '{"results":[]}' }) }, extra: { CRON_SECRET: 's'.repeat(40) } });
        const r = await api(env, 'cron/pull', 'POST', { headers: { 'X-Cron-Secret': 's'.repeat(40) } });
        assert.equal(r.status, 200);
        assert.equal(typeof r.body.news.untaggedRemaining, 'number');
        assert.equal(typeof r.body.news.nextPullInSeconds, 'number');
        const again = await api(env, 'cron/pull', 'POST', { headers: { 'X-Cron-Secret': 's'.repeat(40) } });
        assert.equal(again.body.news.skipped, true, 'the app enforces its own cooldown');
        assert.ok(again.body.news.nextPullInSeconds > 0);
    } finally { globalThis.fetch = realFetch; }
});
