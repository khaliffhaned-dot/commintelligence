import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, bizSignUp } from './helpers.js';
import { MODEL_MAP } from '../functions/_lib/ai-router.js';

const NOW = Math.floor(Date.now() / 1000);

test('each AI feature runs on its own model', () => {
    const used = [MODEL_MAP['text.summarize'], MODEL_MAP['text.explain'], MODEL_MAP['translation'], MODEL_MAP['text.embeddings']];
    assert.equal(new Set(used).size, 4, used.join(', '));
});

test('translate: a Malay headline goes through the translation model; English is returned unchanged; empty and signed-out are refused', async () => {
    const seen = [];
    const env = makeEnv({ ai: { run: async (model, input) => { seen.push([model, input]); return { translated_text: 'The government will build a new school' }; } } });
    const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const ms = await api(env, 'translate', 'POST', { cookie: u.cookie, body: { text: 'Kerajaan akan bina sekolah baharu untuk rakyat' } });
    assert.equal(ms.status, 200); assert.equal(ms.body.from, 'ms'); assert.match(ms.body.translation, /new school/);
    assert.equal(seen[0][0], MODEL_MAP['translation']); assert.equal(seen[0][1].source_lang, 'malay'); assert.equal(seen[0][1].target_lang, 'english');
    const en = await api(env, 'translate', 'POST', { cookie: u.cookie, body: { text: 'Bank posts record profit' } });
    assert.equal(en.body.unchanged, true); assert.equal(seen.length, 1);
    assert.equal((await api(env, 'translate', 'POST', { cookie: u.cookie, body: { text: ' ' } })).status, 400);
    assert.equal((await api(env, 'translate', 'POST', { cookie: '', body: { text: 'Kerajaan akan bina sekolah' } })).status, 401);
});

test('r3-explain: explains one flagged story with the explain model, never a legal verdict; an unflagged or unknown story is refused', async () => {
    const seen = [];
    const env = makeEnv({ ai: { run: async (model, input) => { seen.push(model); return { response: 'Flagged for royalty wording. Check the story itself. This is an estimate.' }; } } });
    const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const ins = (id, title) => env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,1)').run(id, title, 'https://x.test/' + id, 'The Star', NOW - 600, NOW - 600);
    ins('r1', 'Police report lodged over insult to Sultan Ibrahim'); ins('r2', 'Bank posts record profit');
    const ok = await api(env, 'r3-explain', 'POST', { cookie: u.cookie, body: { id: 'r1' } });
    assert.equal(ok.status, 200); assert.match(ok.body.explanation, /estimate/); assert.equal(seen[0], MODEL_MAP['text.explain']);
    assert.equal((await api(env, 'r3-explain', 'POST', { cookie: u.cookie, body: { id: 'r2' } })).status, 400);
    assert.equal((await api(env, 'r3-explain', 'POST', { cookie: u.cookie, body: { id: 'nope' } })).status, 404);
    assert.equal((await api(env, 'r3-explain', 'POST', { cookie: '', body: { id: 'r1' } })).status, 401);
});
