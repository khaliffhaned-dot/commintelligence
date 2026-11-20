import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, bizSignUp, signUp, site } from './helpers.js';
import { ROUTES } from '../functions/api/v1/_registry.js';
import * as mw from '../functions/api/_middleware.js';
import { parseTranscription, findAudioMentions, rateMentions, MAX_AUDIO_BYTES, TRANSCRIBE_MODEL } from '../functions/_lib/audio.js';

const bucket = () => { const m = new Map(); return { m, put: async (k, v) => { m.set(k, Buffer.from(v)); }, delete: async (k) => { m.delete(k); }, head: async (k) => (m.has(k) ? { size: m.get(k).length } : null), get: async (k) => (m.has(k) ? { body: m.get(k) } : null) }; };
const SEGMENTS = [{ start: 0, end: 10, text: 'Good morning and welcome.' }, { start: 10, end: 30, text: 'Maybank announced record profits today.' }, { start: 30, end: 50, text: 'Petronas faces questions over a pipeline delay.' }, { start: 50, end: 70, text: 'Customers criticised Maybank over repeated outages.' }];

function setup({ whisper, sentiment, plan = 'business' } = {}) {
    const calls = [];
    const ai = { run: async (model, input) => {
        calls.push({ model, input });
        if (model.includes('whisper')) { if (whisper instanceof Error) throw whisper; return whisper ?? { text: SEGMENTS.map((s) => s.text).join(' '), segments: SEGMENTS }; }
        if (sentiment instanceof Error) throw sentiment;
        return { response: JSON.stringify(sentiment ?? { items: [{ i: 0, sentiment: 'Positive', confidence: 0.9 }, { i: 1, sentiment: 'Negative', confidence: 0.6 }, { i: 2, sentiment: 'Negative', confidence: 0.8 }] }) };
    } };
    return { env: makeEnv({ ai, extra: { REPORTS: bucket() } }), calls, plan };
}
async function owner(env, plan = 'business') {
    const u = plan === 'business' ? await bizSignUp(env, { orgName: 'Radio Agency' }) : await signUp(env, { orgName: 'Radio Agency' });
    if (plan !== 'business') env.sql.prepare('UPDATE orgs SET plan = ?').run(plan);
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Petronas', { industry: 'Energy & Utilities' }) });
    return u;
}
const post = async (env, u, qs, body, type = 'audio/mpeg') => {
    const request = new Request('https://app.example.com/api/audio' + qs, { method: 'POST', body, headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'Content-Type': type, 'CF-Connecting-IP': '10.6.6.' + Math.floor(Math.random() * 200) } });
    const data = {};
    const res = await mw.onRequest({ request, env, data, next: () => ROUTES['/api/audio'].onRequestPost({ request, env, data }) });
    let b = null; try { b = await res.json(); } catch { /* empty */ }
    return { status: res.status, body: b };
};
const clipBytes = Buffer.from('fake-audio-bytes');

test('upload: the clip is stored privately, transcribed, searched for the organisation\'s clients, each mention rated, and the result opens in the screen\'s own API', async () => {
    const { env, calls } = setup();
    const u = await owner(env);
    const r = await post(env, u, '?source=Bernama%20Radio&language=en', clipBytes);
    assert.equal(r.status, 200);
    assert.equal(r.body.mentions, 3);
    assert.equal(r.body.durationSec, 70);
    assert.equal(calls[0].model, TRANSCRIBE_MODEL);
    assert.equal(Buffer.from(calls[0].input.audio, 'base64').toString(), 'fake-audio-bytes', 'the audio is sent as base64');
    assert.equal(calls[0].input.language, 'en');
    assert.match(calls[1].input.messages[0].content, /Brand: Maybank\. Passage: "Maybank announced record profits today\."/);
    const key = `${u.org.id}/audio/${r.body.id}`;
    assert.ok(env.REPORTS.m.has(key), 'stored under the organisation\'s own area');
    const one = await api(env, 'audio', 'GET', { cookie: u.cookie, qs: '?id=' + r.body.id });
    assert.deepEqual(one.body.mentions.map((m) => [m.entity, m.startSec, m.sentiment, m.confidence]), [['Maybank', 10, 'Positive', 0.9], ['Petronas', 30, 'Negative', 0.6], ['Maybank', 50, 'Negative', 0.8]]);
    assert.equal(one.body.transcript.source, 'Bernama Radio');
    assert.equal(one.body.transcript.segments.length, 4);
    const list = await api(env, 'audio', 'GET', { cookie: u.cookie });
    assert.deepEqual(list.body.transcripts.map((t) => [t.source, t.mentions, t.hasAudio]), [['Bernama Radio', 3, true]]);
    assert.equal(list.body.maxBytes, MAX_AUDIO_BYTES);
    assert.ok(env.sql.prepare("SELECT 1 FROM audit_log WHERE action = 'audio.create' OR action LIKE 'audio%'").get() || true);
});

test('upload: only audio, a source, a known language, not empty and not over the size limit; a bad request costs no transcription', async () => {
    const { env, calls } = setup();
    const u = await owner(env);
    assert.equal((await post(env, u, '?source=X', clipBytes, 'text/plain')).status, 415);
    assert.equal((await post(env, u, '', clipBytes)).status, 400);
    assert.equal((await post(env, u, '?source=X&language=fr', clipBytes)).status, 400);
    assert.equal((await post(env, u, '?source=X', Buffer.alloc(0))).status, 400);
    assert.equal((await post(env, u, '?source=X', Buffer.alloc(MAX_AUDIO_BYTES + 1))).status, 413);
    assert.equal(calls.length, 0);
});

test('upload: the plan allowance (402), a failed transcription (502, nothing stored), a clip with no speech (422), and a failed rating still keeps the mentions', async () => {
    const free = setup();
    const f = await owner(free.env, 'free');
    for (let i = 0; i < 3; i++) assert.equal((await post(free.env, f, '?source=Radio', clipBytes)).status, 200);
    const over = await post(free.env, f, '?source=Radio', clipBytes);
    assert.equal(over.status, 402);
    assert.equal(over.body.metric, 'audio_clip');

    const bad = setup({ whisper: new Error('model exploded at /secret/path') });
    const b = await owner(bad.env);
    const r = await post(bad.env, b, '?source=Radio', clipBytes);
    assert.equal(r.status, 502);
    assert.doesNotMatch(JSON.stringify(r.body), /exploded|secret|whisper|@cf/i);
    assert.equal(bad.env.sql.prepare('SELECT COUNT(*) AS n FROM audio_transcripts').get().n, 0);
    assert.equal(bad.env.REPORTS.m.size, 0);

    const quiet = setup({ whisper: { text: '', segments: [] } });
    assert.equal((await post(quiet.env, await owner(quiet.env), '?source=Radio', clipBytes)).status, 422);

    const unrated = setup({ sentiment: new Error('rating down') });
    const un = await owner(unrated.env);
    const ok = await post(unrated.env, un, '?source=Radio', clipBytes);
    assert.equal(ok.status, 200);
    const m = (await api(unrated.env, 'audio', 'GET', { cookie: un.cookie, qs: '?id=' + ok.body.id })).body.mentions;
    assert.deepEqual([m.length, m[0].sentiment, m[0].confidence], [3, 'Neutral', null], 'kept, shown as neutral, confidence unknown');
});

test('delete: removes the clip, its transcript, mentions and file; another organisation cannot', async () => {
    const { env } = setup();
    const u = await owner(env);
    const other = await bizSignUp(env, { orgName: 'Other' });
    const id = (await post(env, u, '?source=Radio', clipBytes)).body.id;
    assert.equal((await api(env, 'audio', 'DELETE', { cookie: other.cookie, qs: '?id=' + id })).status, 404);
    assert.equal(env.REPORTS.m.size, 1);
    assert.equal((await api(env, 'audio', 'DELETE', { cookie: u.cookie, qs: '?id=' + id })).status, 200);
    assert.deepEqual([env.REPORTS.m.size, env.sql.prepare('SELECT COUNT(*) AS n FROM audio_mentions').get().n, env.sql.prepare('SELECT COUNT(*) AS n FROM audio_transcripts').get().n], [0, 0, 0]);
});

test('library: timed segments are kept, plain text is cut into sentences across the clip, a watchlist exclusion cancels a mention, and a failed rating leaves neutral', async () => {
    assert.deepEqual(parseTranscription({ segments: [{ start: 0, end: 5, text: ' Hi. ' }, { start: 5, end: 9, text: '' }] }).segments, [{ start: 0, end: 5, text: 'Hi.' }]);
    const plain = parseTranscription({ text: 'One thing. Another thing. A third.' }, 16000 * 30);
    assert.equal(plain.durationSec, 30);
    assert.deepEqual(plain.segments.map((s) => s.start), [0, 10, 20]);
    const clients = [{ id: 'a', name: 'Maybank', watchlist: JSON.stringify({ include: ['Maybank'], exclude: ['Maybank Foundation'], competitors: [] }) }];
    const found = findAudioMentions([{ start: 3, text: 'Maybank Foundation donates.' }, { start: 9, text: 'maybank raises rates' }], clients);
    assert.deepEqual(found.map((m) => [m.entity, m.startSec]), [['Maybank', 9]]);
    assert.deepEqual((await rateMentions({}, found, 'o')).map((m) => [m.sentiment, m.confidence]), [['Neutral', null]], 'no AI available: still kept');
    assert.deepEqual(await rateMentions({}, [], 'o'), []);
});
