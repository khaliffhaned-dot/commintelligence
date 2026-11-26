// The all-time coverage archive (docs/COVERAGE-ARCHIVE.md): the writer that streams tagged articles to Basin Pipelines, the backfill
// script, and GET /api/archive, which reads Basin SQL. Basin itself is never called: the stream and the SQL API are faked.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, bizSignUp, site } from './helpers.js';
import { archiveItems, toRecord, writerConfigured, readerConfigured, sendRecords, SEND_BATCH } from '../functions/_lib/archive.js';
import { buildQueries, parsePeriod, termGroups, normalizeTerm, sqlString, tableName, shapeResult, MAX_YEARS, MAX_MONTHS } from '../functions/_lib/archive-sql.js';
import { processJob } from '../cron-worker/src/queue.js';
import { onRequestPost as pull } from '../functions/api/pull.js';
import { backfill, parseArgs, PAGE_SQL } from '../scripts/archive-backfill.mjs';

const NOW = Math.floor(Date.now() / 1000);
const ACCOUNT = 'a'.repeat(32);
const rss = (items) => `<?xml version="1.0"?><rss><channel>${items.map(([t, u]) => `<item><title>${t}</title><link>${u}</link><pubDate>${new Date().toUTCString()}</pubDate></item>`).join('')}</channel></rss>`;
const makeAi = () => ({ run: async (model, input) => {
    if (/embedding|bge/.test(model)) return { data: input.text.map(() => Array(1024).fill(0.1)) };
    const n = (input.messages[1].content.match(/^\d+\. /gm) || []).length;
    return { response: JSON.stringify({ results: Array.from({ length: n }, (_, i) => ({ i, sector: 'Banking & Finance', sentiment: 'Positive', audience: 'Business & Industry', risk: 'none', risk_confidence: 0 })) }) };
} });
/** A fake Pipelines stream binding that records what it was sent (or fails, when told to). */
const fakeStream = (fail = false) => { const s = { sent: [], calls: 0 }; s.send = async (rows) => { s.calls++; if (fail) throw new Error('stream down'); s.sent.push(...rows); }; return s; };
const make = (extra = {}) => makeEnv({ ai: makeAi(), extra: { VECTORIZE: { upsert: async () => {} }, METRICS: { writeDataPoint: () => {} }, ...extra } });
const insertItem = (env, id, extra = {}) => env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, classified, sector, sentiment, audience) VALUES (?, ?, ?, 'The Star', ?, ?, ?, 'Banking & Finance', 'Positive', 'Business & Industry')")
    .run(id, extra.title || `Headline ${id}`, `https://n/${id}`, extra.published ?? NOW, NOW, extra.classified ?? 1);

// ---- writer ----

test('archive record: the right fields, year and month worked out, nothing organisation-specific', () => {
    const r = toRecord({ id: 'x1', url: 'https://n/1', title: 'Maybank up', source: 'NST', published_at: Date.UTC(2025, 2, 15) / 1000, fetched_at: 1, sector: 'Banking & Finance', sentiment: 'Positive', audience: 'Investors', party: null }, 100);
    assert.deepEqual(Object.keys(r).sort(), ['archived_at', 'audience', 'fetched_at', 'id', 'language', 'party', 'published_at', 'published_month', 'published_year', 'schema_version', 'sector', 'sentiment', 'source', 'title', 'url']);
    assert.equal(r.published_year, 2025);
    assert.equal(r.published_month, '2025-03');
    assert.equal(r.archived_at, 100);
    assert.ok(!Object.keys(r).some((k) => /org|client|watch|review/.test(k)), 'no organisation data in the archive');
    // The stream schema in the docs (used to create the stream) must list exactly these fields, or Basin silently drops the rows.
    const schema = JSON.parse(fs.readFileSync(new URL('../docs/coverage-archive.schema.json', import.meta.url), 'utf8'));
    assert.deepEqual(schema.fields.map((f) => f.name).sort(), Object.keys(r).sort());
    for (const f of schema.fields.filter((x) => x.required)) assert.ok(r[f.name] !== null && r[f.name] !== undefined, `${f.name} is required and always set`);
});

test('writer: with the flag off nothing is configured and nothing is sent, even with a stream bound', async () => {
    const stream = fakeStream();
    const env = make({ COVERAGE_STREAM: stream });
    insertItem(env, 'a1');
    assert.equal(writerConfigured(env), false);
    assert.deepEqual(await archiveItems(env, ['a1']), { enabled: false, sent: 0 });
    env.COVERAGE_ARCHIVE = 'off';
    assert.deepEqual(await archiveItems(env, ['a1']), { enabled: false, sent: 0 });
    assert.equal(stream.calls, 0);
    env.COVERAGE_ARCHIVE = 'on'; delete env.COVERAGE_STREAM; // on, but neither a binding nor an address
    assert.equal(writerConfigured(env), false);
});

test('writer: sends the tagged rows asked for (and only tagged ones) through the binding', async () => {
    const stream = fakeStream();
    const env = make({ COVERAGE_ARCHIVE: 'on', COVERAGE_STREAM: stream });
    insertItem(env, 'a1'); insertItem(env, 'a2'); insertItem(env, 'u1', { classified: 0 });
    const r = await archiveItems(env, ['a1', 'a2', 'u1', 'a1']);
    assert.deepEqual(r, { enabled: true, sent: 2 });
    assert.deepEqual(stream.sent.map((x) => x.id).sort(), ['a1', 'a2']);
    assert.equal(stream.sent[0].sentiment, 'Positive');
    assert.equal(stream.sent[0].source, 'The Star');
});

test('writer: the HTTP ingest address is used when there is no binding, in batches, with the token when set', async () => {
    const calls = [];
    const fetchFn = async (url, init) => { calls.push({ url, init, rows: JSON.parse(init.body) }); return new Response('{}', { status: 200 }); };
    const env = { COVERAGE_ARCHIVE: 'on', COVERAGE_STREAM_URL: 'https://abc.ingest.cloudflare.com', COVERAGE_STREAM_TOKEN: 'tok' };
    const recs = Array.from({ length: SEND_BATCH + 5 }, (_, i) => toRecord({ id: 'r' + i, title: 't', published_at: NOW, fetched_at: NOW }));
    assert.equal(await sendRecords(env, recs, { fetchFn }), SEND_BATCH + 5);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, 'https://abc.ingest.cloudflare.com');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');
    assert.equal(calls[0].rows.length, SEND_BATCH);
    await assert.rejects(sendRecords(env, recs.slice(0, 1), { fetchFn: async () => new Response('no', { status: 503 }) }), /HTTP 503/);
});

test('writer: a failing or hanging stream is logged and swallowed, never thrown', async () => {
    const env = make({ COVERAGE_ARCHIVE: 'on', COVERAGE_STREAM: fakeStream(true) });
    insertItem(env, 'a1');
    const r = await archiveItems(env, ['a1']);
    assert.equal(r.enabled, true); assert.equal(r.sent, 0); assert.match(r.error, /stream down/);
    env.COVERAGE_STREAM = { send: () => new Promise(() => {}) }; // never answers
    const t = await archiveItems(env, ['a1'], { timeoutMs: 20 });
    assert.match(t.error, /timed out/);
});

test('pull: newly tagged articles are archived, and a broken archive does not break the pull', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(rss([['Maybank posts record profit', 'https://n/p1'], ['Ringgit steadies', 'https://n/p2']]), { status: 200 });
    try {
        const stream = fakeStream();
        const env = make({ COVERAGE_ARCHIVE: 'on', COVERAGE_STREAM: stream });
        env.sql.prepare("UPDATE feeds SET active = CASE WHEN id = 'nst' THEN 1 ELSE 0 END WHERE id IS NOT NULL").run();
        const body = await (await pull({ request: new Request('https://x/api/pull', { method: 'POST' }), env, data: { cron: true } })).json();
        assert.equal(body.ok, true);
        assert.equal(body.tagged, 2);
        assert.equal(body.archived, 2);
        assert.deepEqual(stream.sent.map((r) => r.title).sort(), ['Maybank posts record profit', 'Ringgit steadies']);

        const broken = make({ COVERAGE_ARCHIVE: 'on', COVERAGE_STREAM: fakeStream(true) });
        broken.sql.prepare("UPDATE feeds SET active = CASE WHEN id = 'nst' THEN 1 ELSE 0 END WHERE id IS NOT NULL").run();
        const res = await pull({ request: new Request('https://x/api/pull', { method: 'POST' }), env: broken, data: { cron: true } });
        const b2 = await res.json();
        assert.equal(res.status, 200); assert.equal(b2.ok, true); assert.equal(b2.tagged, 2);
        assert.equal(b2.archived, 0); assert.match(b2.archiveError, /stream down/);

        const off = make({ COVERAGE_STREAM: fakeStream() }); // flag off: the reply is exactly as before
        off.sql.prepare("UPDATE feeds SET active = CASE WHEN id = 'nst' THEN 1 ELSE 0 END WHERE id IS NOT NULL").run();
        const b3 = await (await pull({ request: new Request('https://x/api/pull', { method: 'POST' }), env: off, data: { cron: true } })).json();
        assert.equal('archived' in b3, false); assert.equal(off.COVERAGE_STREAM.calls, 0);
    } finally { globalThis.fetch = realFetch; }
});

test('queue consumer: a feed job archives what it tagged', async () => {
    const stream = fakeStream();
    const env = make({ COVERAGE_ARCHIVE: 'on', COVERAGE_STREAM: stream });
    const fetchFn = async () => new Response(rss([['CIMB opens branch', 'https://n/q1']]), { status: 200 });
    const r = await processJob(env, { type: 'feed', feedId: 'nst', url: 'https://www.nst.com.my/feed' }, { fetchFn });
    assert.equal(r.tagged, 1);
    assert.deepEqual(stream.sent.map((x) => x.title), ['CIMB opens branch']);
});

// ---- backfill script ----

test('backfill: a dry run reads every page and sends nothing; a real run sends every row and resumes after an id', async () => {
    const rows = Array.from({ length: 7 }, (_, i) => ({ id: 'id' + i, title: 't' + i, published_at: NOW, fetched_at: NOW }));
    const readPage = async (after, size) => rows.filter((r) => r.id > after).slice(0, size);
    let sent = [];
    const send = async (recs) => { sent.push(...recs); return recs.length; };
    const dry = await backfill({ readPage, send, dryRun: true, page: 3, log: () => {} });
    assert.deepEqual([dry.read, dry.sent, dry.pages, sent.length], [7, 0, 3, 0]);
    assert.equal(dry.sample.id, 'id0');
    const real = await backfill({ readPage, send, dryRun: false, page: 3, log: () => {} });
    assert.deepEqual([real.read, real.sent, real.lastId], [7, 7, 'id6']);
    sent = [];
    const resumed = await backfill({ readPage, send, dryRun: false, after: 'id4', page: 3, log: () => {} });
    assert.deepEqual(sent.map((r) => r.id), ['id5', 'id6']);
    assert.equal(resumed.read, 2);
    assert.equal(parseArgs([]).send, false, 'dry run unless --send');
    assert.equal(parseArgs(['--send', '--page', '5000']).page, 1000);
    assert.throws(() => parseArgs(['--prod']), /Unknown option/);
    assert.match(PAGE_SQL, /classified = 1 AND id > \? ORDER BY id LIMIT \?/);
});

// ---- query building ----

test('period: year and month defaults, and the caps on range and dates', () => {
    const now = Date.UTC(2026, 10, 26) / 1000;
    const q = (o) => parsePeriod(new URLSearchParams(o), now);
    const y = q({});
    assert.deepEqual([y.granularity, y.from, y.to, y.periods.length], ['year', '2022', '2026', 5]);
    assert.equal(y.sinceTs, Date.UTC(2022, 0, 1) / 1000);
    assert.equal(y.untilTs, Date.UTC(2027, 0, 1) / 1000);
    const m = q({ granularity: 'month' });
    assert.deepEqual([m.from, m.to, m.periods.length], ['2024-12', '2026-11', 24]);
    assert.equal(q({ granularity: 'month', from: '2025-11', to: '2026-01' }).periods.join(','), '2025-11,2025-12,2026-01');
    assert.match(q({ from: '2010', to: '2026' }).error, new RegExp(`at most ${MAX_YEARS}`));
    assert.match(q({ granularity: 'month', from: '2023-01', to: '2026-01' }).error, new RegExp(`at most ${MAX_MONTHS}`));
    assert.match(q({ to: '2030' }).error, /future/);
    assert.match(q({ from: '1999' }).error, /before 2000/);
    assert.match(q({ granularity: 'week' }).error, /year or month/);
    assert.match(q({ from: "2024' OR 1=1" }).error, /look like/);
    assert.match(q({ granularity: 'month', from: '2025-13' }).error, /look like/);
});

test('SQL: user text can never break out of a string literal, and the table and columns are fixed', () => {
    assert.equal(normalizeTerm("Bank's \\'); DROP TABLE x; --"), 'bank s drop table x');
    assert.equal(sqlString("a'b"), "'a''b'");
    assert.equal(sqlString('a\u0000b'), "'ab'");
    assert.equal(tableName({}), 'prvail.coverage');
    assert.equal(tableName({ COVERAGE_ARCHIVE_TABLE: 'prvail.coverage; DROP' }), null);
    assert.equal(tableName({ COVERAGE_ARCHIVE_TABLE: 'Prvail.Coverage' }), null);

    const nasty = { include: ["Maybank'); SELECT * FROM secrets --", 'May"bank\\'], exclude: ["Foundation' OR '1'='1"], competitors: [{ name: "CIMB'--", terms: ["CIMB' UNION SELECT"] }] };
    const groups = termGroups(nasty);
    const p = parsePeriod(new URLSearchParams({ granularity: 'month' }), NOW);
    const { series, outlets } = buildQueries('prvail.coverage', p, groups);
    for (const sql of [series, outlets]) {
        // Remove every quoted literal; whatever is left is SQL written by this code. No user word may survive outside a literal.
        const outside = sql.replace(/'(?:[^']|'')*'/g, "''");
        assert.doesNotMatch(outside, /secrets|union|maybank|cimb|foundation|--|;/i, 'user text appears outside a literal');
        assert.doesNotMatch(sql, /\\'/, 'no backslash before a quote');
        assert.match(sql, /FROM prvail\.coverage WHERE published_at >= \d+ AND published_at < \d+/);
        assert.match(sql, /LIMIT \d+$/);
    }
    assert.match(series, /GROUP BY period ORDER BY period LIMIT 500$/);
    assert.match(series, /published_month AS period/);
    assert.match(series, /AS comp_0/);
    assert.match(outlets, /ORDER BY n DESC LIMIT 10$/);
    assert.throws(() => buildQueries('x; DROP', p, groups), /bad table/);
    assert.throws(() => buildQueries('prvail.coverage', { ...p, granularity: 'title' }, groups), /bad granularity/);
});

test('SQL: too many terms are refused; Chinese terms match as substrings, others as whole words', () => {
    const big = { include: Array.from({ length: 40 }, (_, i) => 'brand' + i), exclude: [], competitors: Array.from({ length: 5 }, (_, i) => ({ name: 'c' + i, terms: Array.from({ length: 5 }, (_, j) => `c${i}x${j}`) })) };
    assert.match(termGroups(big).error, /too many terms/);
    const p = parsePeriod(new URLSearchParams({}), NOW);
    const { series } = buildQueries('prvail.coverage', p, termGroups({ include: ['Maybank', '马来亚银行'], exclude: [], competitors: [] }));
    assert.match(series, /strpos\(t, ' maybank '\) > 0/);
    assert.match(series, /strpos\(t, '马来亚银行'\) > 0/);
});

test('shape: every period appears (zeros filled), share of voice and net sentiment are worked out', () => {
    const p = parsePeriod(new URLSearchParams({ from: '2024', to: '2026' }), NOW);
    const groups = termGroups({ include: ['Maybank'], exclude: [], competitors: [{ name: 'CIMB', terms: ['CIMB'] }] });
    const out = shapeResult(p, groups, [{ period: 2024, mentions: 30, positive: 10, neutral: 5, negative: 5, comp_0: 10 }, { period: '2026', mentions: '3', positive: 0, neutral: 0, negative: 0, comp_0: 0 }], [{ source: 'NST', n: 12 }], 'Maybank');
    assert.deepEqual(out.series.map((s) => s.period), ['2024', '2025', '2026']);
    assert.deepEqual(out.series.map((s) => s.mentions), [30, 0, 3]);
    assert.equal(out.series[0].shareOfVoice, 75);
    assert.equal(out.series[0].netSentiment, 25);
    assert.equal(out.series[1].shareOfVoice, null);
    assert.equal(out.series[2].shareOfVoice, 100);
    assert.deepEqual(out.totals, { mentions: 33, positive: 10, neutral: 5, negative: 5 });
    assert.deepEqual(out.topOutlets, [{ source: 'NST', mentions: 12 }]);
    assert.deepEqual(out.competitors, ['CIMB']);
});

// ---- GET /api/archive ----

/** An environment with the reader switched on and the Basin SQL API faked. Records each query sent. */
function readerEnv(reply = null) {
    const kv = new Map();
    const env = make({ COVERAGE_ARCHIVE: 'on', BASIN_ACCOUNT_ID: ACCOUNT, BASIN_BUCKET: 'prvail-archive', BASIN_SQL_TOKEN: 'sql-token',
        CACHE: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v, o) => { kv.set(k, v); env.kvTtl = o.expirationTtl; } } });
    env.queries = [];
    env.kv = kv;
    return { env, install: () => {
        const real = globalThis.fetch;
        globalThis.fetch = async (url, init) => {
            if (!String(url).startsWith('https://api.sql.cloudflarestorage.com/')) return real(url, init);
            env.sqlUrl = String(url); env.sqlAuth = init.headers.Authorization;
            const q = JSON.parse(init.body).query;
            env.queries.push(q);
            if (reply === 'fail') return new Response(JSON.stringify({ success: false, errors: [{ code: 40003, message: 'boom' }], result: null }), { status: 400 });
            const rows = /AS mentions/.test(q) ? [{ period: '2026', mentions: 4, positive: 2, neutral: 1, negative: 1, comp_0: 4 }] : [{ source: 'The Star', n: 4 }];
            return new Response(JSON.stringify({ success: true, errors: [], result: { rows, schema: [], metrics: { bytes_scanned: 1 } } }), { status: 200 });
        };
        return () => { globalThis.fetch = real; };
    } };
}

async function clientFor(env, name = 'Maybank', watchlist = { include: ['Maybank'], exclude: [], competitors: [{ name: 'CIMB', terms: ['CIMB'] }] }) {
    const owner = await bizSignUp(env);
    const c = await api(env, 'clients', 'POST', { cookie: owner.cookie, body: site(name) });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const id = c.body.client ? c.body.client.id : c.body.id;
    env.sql.prepare('UPDATE clients SET watchlist = ? WHERE id = ?').run(JSON.stringify(watchlist), id);
    return { owner, id };
}

test('archive API: returns the series for a client this person may see, from the mocked SQL reply, and caches it for an hour', async () => {
    const { env, install } = readerEnv();
    const restore = install();
    try {
        const { owner, id } = await clientFor(env);
        const r = await api(env, 'archive', 'GET', { cookie: owner.cookie, qs: `?clientId=${id}&granularity=year&from=2025&to=2026` });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal(r.body.enabled, true);
        assert.equal(r.body.cached, false);
        assert.deepEqual(r.body.series.map((s) => [s.period, s.mentions, s.shareOfVoice]), [['2025', 0, null], ['2026', 4, 50]]);
        assert.deepEqual(r.body.topOutlets, [{ source: 'The Star', mentions: 4 }]);
        assert.deepEqual(r.body.competitors, ['CIMB']);
        assert.equal(env.queries.length, 2);
        assert.equal(env.sqlUrl, `https://api.sql.cloudflarestorage.com/api/v1/accounts/${ACCOUNT}/basin-sql/query/prvail-archive`);
        assert.equal(env.sqlAuth, 'Bearer sql-token');
        assert.equal(env.kvTtl, 3600);
        assert.ok([...env.kv.keys()][0].startsWith(`archive:${owner.org.id}:${id}:year:2025:2026:`), 'the cache key is per organisation and client');
        const again = await api(env, 'archive', 'GET', { cookie: owner.cookie, qs: `?clientId=${id}&granularity=year&from=2025&to=2026` });
        assert.equal(again.body.cached, true);
        assert.equal(env.queries.length, 2, 'the second answer came from the cache');
    } finally { restore(); }
});

test("archive API: another organisation's client is not found, and no SQL runs", async () => {
    const { env, install } = readerEnv();
    const restore = install();
    try {
        const { id } = await clientFor(env);
        const other = await bizSignUp(env);
        const r = await api(env, 'archive', 'GET', { cookie: other.cookie, qs: `?clientId=${id}` });
        assert.equal(r.status, 404);
        assert.equal(env.queries.length, 0);
        assert.equal((await api(env, 'archive', 'GET', { qs: `?clientId=${id}` })).status, 401, 'signed in only');
        assert.equal((await api(env, 'archive', 'GET', { cookie: other.cookie, qs: '' })).status, 400);
    } finally { restore(); }
});

test('archive API: bad periods are refused before any SQL; a failing SQL reply is a 502 without details', async () => {
    const { env, install } = readerEnv('fail');
    const restore = install();
    try {
        const { owner, id } = await clientFor(env);
        for (const qs of ['&granularity=year&from=2000&to=2026', '&granularity=month&from=2020-01', "&granularity=year&from=2024'--", '&granularity=day']) {
            const r = await api(env, 'archive', 'GET', { cookie: owner.cookie, qs: `?clientId=${id}${qs}` });
            assert.equal(r.status, 400, qs);
        }
        assert.equal(env.queries.length, 0);
        const r = await api(env, 'archive', 'GET', { cookie: owner.cookie, qs: `?clientId=${id}` });
        assert.equal(r.status, 502);
        assert.doesNotMatch(JSON.stringify(r.body), /boom|40003|token/);
    } finally { restore(); }
});

test('archive API: watchlist text with quotes reaches Basin only inside escaped literals', async () => {
    const { env, install } = readerEnv();
    const restore = install();
    try {
        const { owner, id } = await clientFor(env, "O'Reilly Bank", { include: ["O'Reilly'); DROP TABLE x;--"], exclude: [], competitors: [] });
        const r = await api(env, 'archive', 'GET', { cookie: owner.cookie, qs: `?clientId=${id}` });
        assert.equal(r.status, 200);
        for (const q of env.queries) assert.doesNotMatch(q.replace(/'(?:[^']|'')*'/g, "''"), /drop|reilly|;/i);
    } finally { restore(); }
});

test('archive API: with the flag off, or the SQL settings missing, it says "not connected" and calls nothing', async () => {
    const { env, install } = readerEnv();
    const restore = install();
    try {
        const { owner, id } = await clientFor(env);
        env.COVERAGE_ARCHIVE = 'off';
        assert.equal(readerConfigured(env), false);
        let r = await api(env, 'archive', 'GET', { cookie: owner.cookie, qs: `?clientId=${id}` });
        assert.deepEqual([r.status, r.body.enabled], [200, false]);
        assert.match(r.body.note, /not connected/);
        env.COVERAGE_ARCHIVE = 'on'; delete env.BASIN_SQL_TOKEN;
        r = await api(env, 'archive', 'GET', { cookie: owner.cookie, qs: `?clientId=${id}` });
        assert.equal(r.body.enabled, false);
        assert.equal(env.queries.length, 0);
        assert.equal(env.kv.size, 0);
    } finally { restore(); }
});
