import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv } from './helpers.js';
import { processJob, handleBatch, backoffSeconds, MAX_ATTEMPTS, PermanentJobError } from '../cron-worker/src/queue.js';
import { enqueuePull } from '../functions/_lib/pullqueue.js';

const NOW = Math.floor(Date.now() / 1000);
const rss = (items) => `<?xml version="1.0"?><rss><channel>${items.map(([t, u]) => `<item><title>${t}</title><link>${u}</link><pubDate>${new Date().toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
const okXml = (items) => async () => new Response(rss(items), { status: 200, headers: { 'Content-Type': 'application/rss+xml' } });

/** AI that tags every headline it is given and embeds any text; counts what it was asked. */
const makeAi = () => ({ run: async (model, input) => {
    if (/embedding|bge/.test(model)) return { data: input.text.map(() => Array(1024).fill(0.1)) };
    const n = (input.messages[1].content.match(/^\d+\. /gm) || []).length;
    return { response: JSON.stringify({ results: Array.from({ length: n }, (_, i) => ({ i, sector: 'Banking & Finance', sentiment: 'Positive', audience: 'Business & Industry', risk: 'none', risk_confidence: 0 })) }) };
} });
const make = (extra = {}) => {
    const upserts = [], points = [];
    const env = makeEnv({ ai: makeAi(), extra: { VECTORIZE: { upsert: async (v) => { upserts.push(...v); } }, METRICS: { writeDataPoint: (p) => points.push(p) }, ...extra } });
    env.upserts = upserts; env.points = points;
    return env;
};
/** A queue message that records what the consumer did with it. */
const msg = (body, attempts = 1) => { const m = { body, attempts, acked: false, retried: null }; m.ack = () => { m.acked = true; }; m.retry = (o) => { m.retried = o; }; return m; };
const failedRows = (env) => env.sql.prepare('SELECT * FROM failed_jobs').all();

// ---- one job ----

test('feed job: reads the feed, stores what is new, tags it, embeds it and records the metric', async () => {
    const env = make();
    const r = await processJob(env, { type: 'feed', feedId: 'nst', url: 'https://www.nst.com.my/feed' }, { fetchFn: okXml([['Maybank posts record profit', 'https://n/1'], ['Ringgit steadies on trade data', 'https://n/2']]) });
    assert.equal(r.newItems, 2);
    assert.equal(r.tagged, 2);
    assert.equal(r.embedded, 2);
    const rows = env.sql.prepare('SELECT title, classified, sector, embedded FROM items ORDER BY title').all();
    assert.deepEqual(rows.map((x) => [x.classified, x.sector, x.embedded]), [[1, 'Banking & Finance', 1], [1, 'Banking & Finance', 1]]);
    assert.equal(env.upserts.length, 2, 'both vectors went to the index');
    const feed = env.sql.prepare("SELECT last_ok, last_items, last_error FROM feeds WHERE id = 'nst'").get();
    assert.deepEqual([feed.last_ok, feed.last_items, feed.last_error], [1, 2, null], 'feed health is recorded');
    assert.ok(env.points.some((p) => p.blobs[0] === 'queue.job' && p.blobs[1] === 'feed'), 'a queue.job metric was written');
});

test('feed job: the same story again is not stored twice', async () => {
    const env = make();
    const fetchFn = okXml([['Same headline', 'https://n/same']]);
    const job = { type: 'feed', feedId: 'nst', url: 'https://www.nst.com.my/feed' };
    assert.equal((await processJob(env, job, { fetchFn })).newItems, 1);
    assert.equal((await processJob(env, job, { fetchFn })).newItems, 0);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM items').get().n, 1);
});

test('feed job: a feed switched off or removed since it was queued is skipped, not failed', async () => {
    const env = make();
    env.sql.prepare("UPDATE feeds SET active = 0 WHERE id = 'nst'").run();
    assert.match((await processJob(env, { type: 'feed', feedId: 'nst', url: 'https://www.nst.com.my/feed' }, { fetchFn: okXml([]) })).skipped, /gone or switched off/);
    assert.match((await processJob(env, { type: 'feed', feedId: 'nope', url: 'https://x.example/feed' }, { fetchFn: okXml([]) })).skipped, /gone/);
});

test('feed job: an unreadable feed throws (so it is retried) and its health shows why', async () => {
    const env = make();
    await assert.rejects(processJob(env, { type: 'feed', feedId: 'nst', url: 'https://www.nst.com.my/feed' }, { fetchFn: async () => new Response('down', { status: 503 }) }), /HTTP 503/);
    assert.equal(env.sql.prepare("SELECT last_error FROM feeds WHERE id = 'nst'").get().last_error, 'HTTP 503');
});

test('tag and embed jobs clear the backlog; GNews is skipped when it is not set up; unknown or malformed jobs are permanent errors', async () => {
    const env = make();
    env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES ('b1','Backlog headline','https://n/b1','S',?,?,0)").run(NOW, NOW);
    assert.equal((await processJob(env, { type: 'tag' })).tagged, 1);
    assert.equal((await processJob(env, { type: 'embed' })).embedded, 1);
    assert.match((await processJob(env, { type: 'gnews' })).skipped, /not configured/);
    for (const bad of [null, {}, { type: 'explode' }, { type: 'feed' }, { type: 'feed', feedId: 'x', url: 'file:///etc/passwd' }]) {
        await assert.rejects(processJob(env, bad), PermanentJobError, JSON.stringify(bad));
    }
});

// ---- retries and the failed-jobs record ----

test('backoff doubles from 30 seconds and stops at 15 minutes', () => {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(backoffSeconds), [30, 60, 120, 240, 480, 900, 900]);
    assert.equal(MAX_ATTEMPTS, 3);
});

test('a job that succeeds is acknowledged', async () => {
    const env = make();
    const m = msg({ type: 'embed' });
    assert.deepEqual(await handleBatch({ queue: 'commet-tasks', messages: [m] }, env), { done: 1, retried: 0, failed: 0 });
    assert.equal(m.acked, true);
});

test('a failing job is retried after 30s, then 60s, and on the third attempt it is recorded in failed_jobs and acknowledged', async () => {
    const env = make();
    const job = { type: 'feed', feedId: 'nst', url: 'https://www.nst.com.my/feed' };
    const down = { fetchFn: async () => new Response('down', { status: 503 }) };

    const first = msg(job, 1);
    await handleBatch({ queue: 'commet-tasks', messages: [first] }, env, down);
    assert.deepEqual([first.acked, first.retried], [false, { delaySeconds: 30 }]);
    const second = msg(job, 2);
    await handleBatch({ queue: 'commet-tasks', messages: [second] }, env, down);
    assert.deepEqual([second.acked, second.retried], [false, { delaySeconds: 60 }]);
    assert.equal(failedRows(env).length, 0, 'nothing is recorded while attempts remain');

    const last = msg(job, 3);
    const out = await handleBatch({ queue: 'commet-tasks', messages: [last] }, env, down);
    assert.equal(last.acked, true, 'acknowledged so it is not retried forever');
    assert.equal(last.retried, null);
    assert.equal(out.failed, 1);
    const [row] = failedRows(env);
    assert.equal(row.queue, 'commet-tasks');
    assert.equal(row.attempts, 3);
    assert.match(row.error, /HTTP 503/);
    assert.deepEqual(JSON.parse(row.payload), job, 'the job is kept exactly as queued, so it can be run again by hand');
    assert.ok(!Number.isNaN(Date.parse(row.failed_at)));
});

test('a job that can never succeed is recorded at once, without pointless retries', async () => {
    const env = make();
    const m = msg({ type: 'explode' }, 1);
    await handleBatch({ queue: 'commet-tasks', messages: [m] }, env);
    assert.equal(m.acked, true);
    assert.equal(m.retried, null);
    assert.match(failedRows(env)[0].error, /Unknown job type/);
});

test('if the failure cannot even be recorded, the message is kept for another delivery instead of being lost', async () => {
    const env = make();
    env.sql.exec('DROP TABLE failed_jobs');
    const m = msg({ type: 'explode' }, 3);
    await handleBatch({ queue: 'commet-tasks', messages: [m] }, env);
    assert.equal(m.acked, false, 'not acknowledged');
    assert.deepEqual(m.retried, { delaySeconds: 60 });
});

test('one bad job does not stop the others in the batch', async () => {
    const env = make();
    const bad = msg({ type: 'explode' }), good = msg({ type: 'embed' });
    const out = await handleBatch({ queue: 'commet-tasks', messages: [bad, good] }, env);
    assert.deepEqual(out, { done: 1, retried: 0, failed: 1 });
    assert.equal(good.acked, true);
});

// ---- the producer ----

const fakeQueue = () => { const batches = []; return { batches, sendBatch: async (m) => { batches.push(m); } }; };

test('producer: one job per active feed, plus the tagging backlog and the embedding top-up, delayed until the feeds have stored their articles', async () => {
    const env = makeEnv({ extra: { TASKS: fakeQueue() } });
    const active = env.sql.prepare('SELECT COUNT(*) AS n FROM feeds WHERE active = 1').get().n;
    const r = await enqueuePull(env, NOW);
    assert.equal(r.queued, active + 2);
    const sent = env.TASKS.batches.flat();
    assert.equal(sent.filter((m) => m.body.type === 'feed').length, active);
    assert.equal(sent.find((m) => m.body.type === 'tag').delaySeconds, 90);
    assert.equal(sent.find((m) => m.body.type === 'embed').delaySeconds, 150);
    assert.ok(sent.filter((m) => m.body.type === 'feed').every((m) => m.body.feedId && /^https?:\/\//.test(m.body.url)));
    assert.equal(env.sql.prepare("SELECT value FROM meta WHERE key = 'last_pull'").get().value, String(NOW), 'the pause starts once the jobs are queued');
});

test('producer: respects the 60 second pause between runs, and adds a GNews job only when GNews is set up', async () => {
    const env = makeEnv({ extra: { TASKS: fakeQueue(), GNEWS_API_KEY: 'k' } });
    const first = await enqueuePull(env, NOW);
    assert.ok(env.TASKS.batches.flat().some((m) => m.body.type === 'gnews'));
    const again = await enqueuePull(env, NOW + 20);
    assert.equal(again.skipped, true);
    assert.equal(again.nextPullInSeconds, 40);
    assert.equal(env.TASKS.batches.length, first.queued > 100 ? 2 : 1, 'nothing more was queued');
    assert.equal((await enqueuePull(env, NOW + 61)).skipped, false);
});

test('producer: sends in chunks of at most 100, the most a queue accepts at once', async () => {
    const env = makeEnv({ extra: { TASKS: fakeQueue() } });
    const ins = env.sql.prepare('INSERT INTO feeds (id, name, url, lang, active, created_at) VALUES (?,?,?,?,1,?)');
    for (let i = 0; i < 150; i++) ins.run('bulk' + i, 'Bulk ' + i, `https://bulk${i}.example.com/feed`, 'en', NOW);
    await enqueuePull(env, NOW);
    assert.ok(env.TASKS.batches.length >= 2);
    assert.ok(env.TASKS.batches.every((b) => b.length <= 100));
});

// ---- the scheduled endpoint ----

const CRON = { CRON_SECRET: 'cron-secret-0123456789abcdef-long' };
const callCron = (env) => api(env, 'cron/pull', 'POST', { headers: { 'X-Cron-Secret': CRON.CRON_SECRET } });

test('/api/cron/pull with QUEUE_PIPELINE=1 queues the jobs and still answers in the shape the scheduler reads', async () => {
    const env = makeEnv({ ai: makeAi(), extra: { ...CRON, QUEUE_PIPELINE: '1', TASKS: fakeQueue() } });
    const r = await callCron(env);
    assert.equal(r.status, 200);
    assert.equal(r.body.news.mode, 'queue');
    assert.ok(r.body.news.queued > 0);
    assert.equal(r.body.news.untaggedRemaining, 0, 'the scheduler stops asking for more rounds');
    assert.equal(r.body.news.skipped, false);
    assert.equal(r.body.ok, true);
});

test('/api/cron/pull without the flag does what it always did: no queue is used', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => new Response(rss([['Direct pull headline', 'https://n/direct']]), { status: 200, headers: { 'Content-Type': 'application/rss+xml' } });
    try {
        const env = makeEnv({ ai: makeAi(), extra: { ...CRON, TASKS: fakeQueue() } });
        const r = await callCron(env);
        assert.equal(r.body.news.mode, undefined);
        assert.equal(env.TASKS.batches.length, 0);
        assert.ok(r.body.news.newItems >= 1, 'the direct pull ran');
    } finally { globalThis.fetch = real; }
});

test('/api/cron/pull: if the queue cannot be written to, the direct pull runs instead, so collection never stops', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => new Response(rss([['Fallback headline', 'https://n/fb']]), { status: 200, headers: { 'Content-Type': 'application/rss+xml' } });
    try {
        const env = makeEnv({ ai: makeAi(), extra: { ...CRON, QUEUE_PIPELINE: '1', TASKS: { sendBatch: async () => { throw new Error('queue unavailable'); } } } });
        const r = await callCron(env);
        assert.equal(r.status, 200);
        assert.equal(r.body.news.mode, undefined, 'not the queue path');
        assert.ok(r.body.news.newItems >= 1, 'the direct pull took over');
    } finally { globalThis.fetch = real; }
});

// ---- the deployed configuration ----

test('the cron Worker is wired as the consumer of commet-tasks, with the bindings the jobs use', () => {
    const cfg = fs.readFileSync(new URL('../cron-worker/wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const parsed = JSON.parse(cfg);
    assert.equal(parsed.queues.consumers[0].queue, 'commet-tasks');
    assert.equal(parsed.queues.consumers[0].max_retries, 3);
    for (const k of ['d1_databases', 'ai', 'vectorize', 'analytics_engine_datasets']) assert.ok(parsed[k], k + ' is bound');
    const main = JSON.parse(fs.readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
    assert.equal(main.queues.producers[0].queue, 'commet-tasks', 'the app produces to the same queue');
    assert.equal(main.queues.producers[0].binding, 'TASKS');
});
