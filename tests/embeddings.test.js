import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv } from './helpers.js';
import { embedPending, embedTexts, EMBED_DIM, EMBED_TAG, EMBED_BATCH, EMBED_PER_RUN } from '../functions/_lib/semantic.js';

const MODEL = '@cf/baai/bge-m3';
const NOW = 1_800_000_000;

/** A stand-in AI that produces vectors of a chosen size, and an index that records what it is given. */
function setup({ dim = EMBED_DIM, indexDim = EMBED_DIM, items = 70, embedded = 0 } = {}) {
    const calls = [], upserts = [];
    const ai = { run: async (model, input) => { calls.push({ model, input }); return { data: input.text.map(() => Array(dim).fill(0.5)) }; } };
    const VECTORIZE = { describe: async () => ({ dimensions: indexDim }), upsert: async (v) => { upserts.push(...v); }, query: async () => ({ matches: [] }) };
    const env = makeEnv({ ai, extra: { VECTORIZE } });
    const ins = env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified, embedded) VALUES (?,?,?,?,?,?,0,?)');
    for (let i = 0; i < items; i++) ins.run(`i${i}`, `Headline ${i}`, `https://n.example.com/${i}`, 's', NOW - i, NOW, i < embedded ? 1 : 0);
    return { env, calls, upserts };
}
const meta = (env, key) => (env.sql.prepare('SELECT value FROM meta WHERE key = ?').get(key) || {}).value;
const waiting = (env) => env.sql.prepare('SELECT COUNT(*) AS n FROM items WHERE embedded = 0').get().n;

test('the embedding model produces exactly the size of the index (1024), and the constants say so', () => {
    assert.equal(EMBED_DIM, 1024);
    assert.equal(EMBED_TAG, 'bge-m3-1024');
});

test('embedPending: embeds in batches with the right model, stores one vector per article at the index size, newest first, and marks them done', async () => {
    const { env, calls, upserts } = setup({ items: 70 });
    const added = await embedPending(env);
    assert.equal(added, 70);
    assert.deepEqual(calls.map((c) => c.input.text.length), [EMBED_BATCH, EMBED_BATCH, 70 - 2 * EMBED_BATCH]);
    assert.ok(calls.every((c) => c.model === MODEL), 'a model that exists, with the right size');
    assert.equal(upserts.length, 70);
    assert.ok(upserts.every((u) => u.values.length === EMBED_DIM));
    assert.equal(upserts[0].id, 'i0', 'the newest article first');
    assert.equal(waiting(env), 0);
    assert.equal(meta(env, 'embed_error'), undefined);
});

test('embedPending: a run handles at most EMBED_PER_RUN articles, and the rest wait for the next run', async () => {
    const { env } = setup({ items: EMBED_PER_RUN + 40 });
    await embedPending(env);
    assert.equal(waiting(env), 40);
    await embedPending(env);
    assert.equal(waiting(env), 0);
});

test('embedPending: a model that returns the wrong size is caught before anything is stored, and the failure is recorded where it can be seen', async () => {
    const { env, upserts } = setup({ dim: 768, items: 10 });
    await assert.rejects(embedPending(env), /embedding size mismatch.*768.*1024/);
    assert.equal(upserts.length, 0, 'nothing wrong-sized reaches the index');
    assert.equal(waiting(env), 10, 'and nothing is marked as done');
    assert.match(meta(env, 'embed_error'), /768.*1024/);
    assert.ok(Number(meta(env, 'embed_error_at')) > 0);
});

test('embedPending: an index of another size is reported before any model is paid for', async () => {
    const { env, calls } = setup({ indexDim: 768, items: 10 });
    await assert.rejects(embedPending(env), /search index holds 768 values.*produces 1024.*recreated/);
    assert.equal(calls.length, 0, 'no model call was made');
    assert.match(meta(env, 'embed_error'), /recreated at 1024/);
});

test('embedPending: a successful run clears an earlier error', async () => {
    const { env } = setup({ items: 5 });
    env.sql.prepare("INSERT INTO meta (key, value) VALUES ('embed_error', 'old problem'), ('embed_error_at', '1')").run();
    await embedPending(env);
    assert.equal(meta(env, 'embed_error'), undefined);
    assert.equal(meta(env, 'embed_error_at'), undefined);
});

test('a new embedding model re-embeds everything once (vectors from different models cannot be compared), and not again', async () => {
    const { env, calls } = setup({ items: 40, embedded: 30 }); // 30 were embedded by an earlier model; no tag stored yet
    assert.equal(waiting(env), 10);
    await embedPending(env);
    assert.equal(calls.reduce((n, c) => n + c.input.text.length, 0), 40, 'all 40 were embedded again, not only the 10 waiting');
    assert.equal(meta(env, 'embed_model'), EMBED_TAG);
    calls.length = 0;
    await embedPending(env);
    assert.equal(calls.length, 0, 'the second run has nothing to do');
    env.sql.prepare("UPDATE meta SET value = 'some-older-tag' WHERE key = 'embed_model'").run();
    await embedPending(env);
    assert.equal(calls.reduce((n, c) => n + c.input.text.length, 0), 40, 'a changed tag starts the re-embedding again');
});

test('embedTexts: wrong count or wrong size is an error, never silently accepted', async () => {
    const env = { AI: { run: async () => ({ data: [Array(EMBED_DIM).fill(1)] }) } };
    await assert.rejects(embedTexts(env, ['a', 'b']), /1 vectors for 2 texts/);
    const wrong = { AI: { run: async () => ({ data: [[1, 2, 3]] }) } };
    await assert.rejects(embedTexts(wrong, ['a']), /3 values per text.*1024/);
    assert.equal((await embedTexts(env, ['a']))[0].length, EMBED_DIM);
});

test('without a search index nothing is attempted and nothing breaks', async () => {
    const env = makeEnv({ ai: { run: async () => { throw new Error('should not be called'); } } });
    assert.equal(await embedPending(env), 0);
});
