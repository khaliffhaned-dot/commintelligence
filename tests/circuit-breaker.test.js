import test from 'node:test';
import assert from 'node:assert/strict';
import { withBreaker, resetCircuit, circuitState, CircuitOpenError, defaultIsFailure, DEFAULTS } from '../functions/_lib/circuit-breaker.js';
import { fetchGNews } from '../functions/_lib/gnews.js';
import { makeEnv } from './helpers.js';

/** A KV stand-in that stores strings, so state really round-trips through JSON. */
const kv = () => { const m = new Map(); return { m, get: async (k, type) => { const v = m.get(k); return v === undefined ? null : type === 'json' ? JSON.parse(v) : v; }, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } }; };
const envWithKv = () => makeEnv({ extra: { CACHE: kv(), METRICS: { writeDataPoint: () => {} } } });
/** A controllable clock. */
const clock = (start = 1_000_000) => { let t = start; const now = () => t; now.advance = (ms) => { t += ms; }; return now; };
const boom = (status) => () => { const e = new Error('down'); if (status) e.status = status; throw e; };
const fails = async (env, name, n, opts = {}) => { for (let i = 0; i < n; i++) await withBreaker(env, name, boom(), opts).catch(() => {}); };
const audits = (env) => env.sql.prepare("SELECT action, target, actor, org_id FROM audit_log WHERE actor = 'circuit-breaker' ORDER BY created_at, rowid").all();

test('the defaults are the ones specified', () => {
    assert.deepEqual(DEFAULTS, { failureThreshold: 5, resetTimeoutMs: 60000, halfOpenMaxCalls: 3 });
});

test('closed: calls pass through, and a success clears the failure count (only CONSECUTIVE failures trip it)', async () => {
    const env = envWithKv(), now = clock();
    assert.equal(await withBreaker(env, 'a', async () => 'fine', { now }), 'fine');
    await fails(env, 'a', 4, { now });
    assert.equal((await circuitState(env, 'a')).failures, 4);
    await withBreaker(env, 'a', async () => 'ok', { now });
    assert.equal((await circuitState(env, 'a')).failures, 0, 'one success clears the count');
    await fails(env, 'a', 4, { now });
    assert.equal((await circuitState(env, 'a')).state, 'closed', 'four more is still under the threshold');
});

test('closed -> open after 5 failures in a row; then calls are refused without being made', async () => {
    const env = envWithKv(), now = clock();
    await fails(env, 'svc', 5, { now });
    assert.equal((await circuitState(env, 'svc')).state, 'open');
    let called = 0;
    await assert.rejects(withBreaker(env, 'svc', async () => { called++; return 'x'; }, { now }), (e) => e instanceof CircuitOpenError && e.message === 'Service temporarily unavailable' && e.status === 503);
    assert.equal(called, 0, 'the service was not called');
});

test('open: the fallback answers instead (stale data), and nothing is thrown', async () => {
    const env = envWithKv(), now = clock();
    await fails(env, 'svc', 5, { now });
    let called = 0;
    const v = await withBreaker(env, 'svc', async () => { called++; }, { now, fallback: (err) => ({ stale: true, retryAfterMs: err.retryAfterMs }) });
    assert.equal(v.stale, true);
    assert.equal(v.retryAfterMs, 60000, 'says how long until it will be tried again');
    assert.equal(called, 0);
});

test('open -> half-open after the reset time; three good trial calls close it', async () => {
    const env = envWithKv(), now = clock();
    await fails(env, 'svc', 5, { now });
    now.advance(59_000);
    await assert.rejects(withBreaker(env, 'svc', async () => 1, { now }), CircuitOpenError); // 59s: still open
    now.advance(2_000);
    assert.equal(await withBreaker(env, 'svc', async () => 'trial 1', { now }), 'trial 1');
    assert.equal((await circuitState(env, 'svc')).state, 'half_open', 'one success is not yet trust');
    await withBreaker(env, 'svc', async () => 'trial 2', { now });
    assert.equal((await circuitState(env, 'svc')).state, 'half_open');
    await withBreaker(env, 'svc', async () => 'trial 3', { now });
    assert.equal((await circuitState(env, 'svc')).state, 'closed');
    assert.equal((await circuitState(env, 'svc')).failures, 0);
});

test('half-open: one failed trial reopens it at once, and the wait starts again', async () => {
    const env = envWithKv(), now = clock();
    await fails(env, 'svc', 5, { now });
    now.advance(61_000);
    await withBreaker(env, 'svc', async () => 'ok', { now });
    await assert.rejects(withBreaker(env, 'svc', boom(), { now }), /down/);
    const s = await circuitState(env, 'svc');
    assert.equal(s.state, 'open');
    assert.equal(s.openedAt, now(), 'a fresh wait');
    await assert.rejects(withBreaker(env, 'svc', async () => 1, { now }), CircuitOpenError);
});

test('half-open: no more than 3 trial calls are let through before their verdict', async () => {
    const env = envWithKv(), now = clock();
    await fails(env, 'svc', 5, { now });
    now.advance(61_000);
    // Three trials start and none has finished yet.
    let release; const gate = new Promise((r) => { release = r; });
    const inflight = [1, 2, 3].map(() => withBreaker(env, 'svc', () => gate, { now }));
    await new Promise((r) => setTimeout(r, 20));
    let fourth = 0;
    await assert.rejects(withBreaker(env, 'svc', async () => { fourth++; }, { now }), CircuitOpenError);
    assert.equal(fourth, 0, 'a fourth call waits for the trials');
    release('done');
    await Promise.all(inflight);
});

test('a 4xx is not an outage: it does not trip the circuit (a bad key or a used-up quota is our problem)', async () => {
    const env = envWithKv(), now = clock();
    for (let i = 0; i < 10; i++) await withBreaker(env, 'svc', boom(403), { now }).catch(() => {});
    assert.equal((await circuitState(env, 'svc')).state, 'closed');
    for (let i = 0; i < 5; i++) await withBreaker(env, 'svc2', boom(429), { now }).catch(() => {});
    assert.equal((await circuitState(env, 'svc2')).state, 'open', 'a rate limit does count');
    assert.deepEqual([500, 502, 503, 504, 408, 429, undefined].map((s) => defaultIsFailure({ status: s })), [true, true, true, true, true, true, true]);
    assert.deepEqual([400, 401, 403, 404, 422].map((s) => defaultIsFailure({ status: s })), [false, false, false, false, false]);
});

test('the error from the service itself is passed through while the circuit is closed or testing', async () => {
    const env = envWithKv(), now = clock();
    await assert.rejects(withBreaker(env, 'svc', async () => { throw new Error('original message'); }, { now }), /original message/);
});

test('every state change is written to the audit log (system scope) and nothing else is', async () => {
    const env = envWithKv(), now = clock();
    await fails(env, 'gnews', 5, { now });
    now.advance(61_000);
    for (let i = 0; i < 3; i++) await withBreaker(env, 'gnews', async () => 'ok', { now });
    assert.deepEqual(audits(env).map((a) => a.action), ['circuit.open', 'circuit.half_open', 'circuit.closed']);
    assert.ok(audits(env).every((a) => a.target === 'gnews' && a.org_id === 'system'));
    await withBreaker(env, 'gnews', async () => 'ok', { now });
    assert.equal(audits(env).length, 3, 'ordinary calls write nothing');
});

test('state is shared through KV: another isolate (the cron Worker) sees an open circuit', async () => {
    const shared = kv();
    const a = makeEnv({ extra: { CACHE: shared } }), b = makeEnv({ extra: { CACHE: shared } });
    const now = clock();
    await fails(a, 'svc', 5, { now });
    let called = 0;
    await assert.rejects(withBreaker(b, 'svc', async () => { called++; }, { now }), CircuitOpenError);
    assert.equal(called, 0);
    assert.ok([...shared.m.keys()].includes('cb:svc'));
    await resetCircuit(a, 'svc');
    assert.equal(await withBreaker(b, 'svc', async () => 'back', { now }), 'back');
});

test('without KV, or when KV fails, the circuit still works', async () => {
    const now = clock();
    const noKv = makeEnv();
    await resetCircuit(noKv, 'nokv');
    await fails(noKv, 'nokv', 5, { now });
    await assert.rejects(withBreaker(noKv, 'nokv', async () => 1, { now }), CircuitOpenError);

    const broken = makeEnv({ extra: { CACHE: { get: async () => { throw new Error('kv down'); }, put: async () => { throw new Error('kv down'); } } } });
    await resetCircuit(broken, 'brokenkv');
    await fails(broken, 'brokenkv', 5, { now });
    await assert.rejects(withBreaker(broken, 'brokenkv', async () => 1, { now }), CircuitOpenError);
});

// ---- GNews ----

const gnewsEnv = () => makeEnv({ extra: { CACHE: kv(), GNEWS_API_KEY: 'k', METRICS: { writeDataPoint: () => {} } } });
const article = (n) => ({ title: `Malaysia news ${n}`, url: `https://g/${n}`, publishedAt: new Date().toISOString(), source: { name: 'Bernama' } });
const withFetch = async (script, fn) => {
    const real = globalThis.fetch, calls = [];
    globalThis.fetch = async (u) => { calls.push(String(u)); return script(String(u), calls.length); };
    const realTimeout = globalThis.setTimeout;
    globalThis.setTimeout = (f, ms, ...a) => realTimeout(f, ms > 1000 ? 0 : ms, ...a); // skip the 1.1s pause between GNews calls
    try { return await fn(calls); } finally { globalThis.fetch = real; globalThis.setTimeout = realTimeout; }
};
const ok = (articles) => new Response(JSON.stringify({ articles }), { status: 200 });
const err = (status, msg = 'oops') => new Response(JSON.stringify({ errors: [msg] }), { status });

test('GNews: works as before when the service is healthy', async () => {
    await withFetch(() => ok([article(1)]), async (calls) => {
        const env = gnewsEnv(); await resetCircuit(env, 'gnews');
        const r = await fetchGNews(env);
        assert.equal(calls.length, 4);
        assert.equal(r.articles.length, 4);
        assert.deepEqual(r.errors, []);
    });
});

test('GNews: repeated server errors open the circuit, and the next cycle does not touch the service', async () => {
    await withFetch(() => err(503, 'unavailable'), async (calls) => {
        const env = gnewsEnv(); await resetCircuit(env, 'gnews');
        const first = await fetchGNews(env); // 4 failing calls
        assert.equal(calls.length, 4);
        assert.match(first.errors[0], /^HTTP 503: unavailable/, 'the existing error format is kept');
        const second = await fetchGNews(env); // the 5th failure opens it; the rest of the cycle is refused
        assert.equal(calls.length, 5, 'only one more real call, then the circuit opened');
        assert.ok(second.errors.some((e) => /paused after repeated failures/.test(e)));
        const third = await fetchGNews(env);
        assert.equal(calls.length, 5, 'no calls while open');
        assert.deepEqual(third.articles, []);
        assert.match(third.errors[0], /paused/);
    });
});

test('GNews: a used-up quota (403) stops the cycle as before but never opens the circuit', async () => {
    await withFetch(() => err(403, 'quota'), async (calls) => {
        const env = gnewsEnv(); await resetCircuit(env, 'gnews');
        for (let i = 0; i < 8; i++) await fetchGNews(env);
        assert.equal(calls.length, 8, 'one call per cycle: the loop still breaks on a 403');
        assert.equal((await circuitState(env, 'gnews')).state, 'closed');
    });
});
