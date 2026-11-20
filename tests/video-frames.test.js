import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { api, makeEnv, bizSignUp, site } from './helpers.js';
import { findScreenMentions } from '../functions/_lib/audio.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const X = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../media-extract.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1]).toString('base64');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64');

async function setup(seen = { text: ['Breaking: Maybank raises rates'], logos: ['Maybank'] }) {
    const calls = [];
    const ai = { run: async (model, input) => { calls.push({ model, input }); return { response: JSON.stringify(seen) }; } };
    const env = makeEnv({ ai });
    const u = await bizSignUp(env, { orgName: 'Video Agency' });
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Petronas', { industry: 'Energy & Utilities' }) });
    env.sql.prepare("INSERT INTO audio_transcripts (id, org_id, source, kind, language, duration_sec, segments, created_at) VALUES ('v1', ?, 'TV3', 'video', 'en', 60, '[]', 1)").run(u.org.id);
    env.sql.prepare("INSERT INTO audio_transcripts (id, org_id, source, kind, language, duration_sec, segments, created_at) VALUES ('a1', ?, 'Radio', 'audio', 'en', 60, '[]', 1)").run(u.org.id);
    return { env, u, calls };
}
const frames = (n, data = JPEG) => ({ frames: Array.from({ length: n }, (_, i) => ({ t: i * 10, data })) });
const post = (env, u, id, body) => api(env, 'audio-frames', 'POST', { cookie: u.cookie, qs: '?id=' + id, body });

test('frame times are spread evenly through the clip, in the middle of each slice', () => {
    assert.deepEqual(X.frameTimes(60, 6), [5, 15, 25, 35, 45, 55]);
    assert.deepEqual(X.frameTimes(0), []);
    assert.equal(X.frameTimes(10).length, 6);
});

test('on-screen mentions: text or a logo that names a client becomes one mention per client per frame, unrated and marked as seen on screen', async () => {
    const { env, u, calls } = await setup();
    const r = await post(env, u, 'v1', frames(3));
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.framesRead, r.body.framesWithText, r.body.mentions], [3, 3, 3], 'one Maybank mention per frame');
    assert.equal(calls.length, 3, 'one model call per frame, and only one model each');
    assert.match(JSON.stringify(calls[0].input.messages), /data:image\/jpeg;base64,/);
    const d = (await api(env, 'audio', 'GET', { cookie: u.cookie, qs: '?id=v1' })).body.mentions;
    assert.deepEqual(d.map((m) => [m.entity, m.startSec, m.sentiment, m.confidence, m.via]), [['Maybank', 0, 'Neutral', null, 'screen'], ['Maybank', 10, 'Neutral', null, 'screen'], ['Maybank', 20, 'Neutral', null, 'screen']]);
    assert.match(d[0].context, /^On screen: Breaking: Maybank raises rates/);
    // running it again replaces the earlier on-screen mentions instead of piling up
    await post(env, u, 'v1', frames(2));
    assert.equal((await api(env, 'audio', 'GET', { cookie: u.cookie, qs: '?id=v1' })).body.mentions.length, 2);
    assert.doesNotMatch(JSON.stringify(r.body), /qwen|deepseek|@cf\//i);
});

test('frames: only for video clips in your own organisation, 1 to 6 real JPEGs, within the plan', async () => {
    const { env, u, calls } = await setup();
    const o = await bizSignUp(env, { orgName: 'Other' });
    assert.equal((await post(env, u, 'a1', frames(1))).status, 400, 'an audio clip has no frames');
    assert.equal((await post(env, o, 'v1', frames(1))).status, 404, 'not another organisation\'s clip');
    assert.equal((await post(env, u, 'nope', frames(1))).status, 404);
    assert.equal((await post(env, u, 'v1', frames(0))).status, 400);
    assert.equal((await post(env, u, 'v1', frames(7))).status, 400);
    assert.equal((await post(env, u, 'v1', frames(1, PNG))).status, 415, 'a PNG is not accepted');
    assert.equal((await post(env, u, 'v1', frames(1, 'not base64 !!'))).status, 400);
    assert.equal((await post(env, u, 'v1', { frames: [{ t: 999, data: JPEG }] })).status, 400, 'a time past the end of the clip');
    assert.equal((await post(env, u, 'v1', { frames: [{ t: 1, data: 'A'.repeat(600001) }] })).status, 400, 'too large');
    assert.equal(calls.length, 0, 'nothing reached the model');
    env.sql.prepare("UPDATE orgs SET plan = 'free' WHERE id = ?").run(u.org.id);
    env.sql.prepare("INSERT INTO usage (org_id, metric, period, n) VALUES (?, 'ai_request', ?, 50)").run(u.org.id, new Date().toISOString().slice(0, 7));
    assert.equal((await post(env, u, 'v1', frames(1))).status, 402);
});

test('unreadable frames and unrelated text give no mentions, and the library matches names the way watchlists do', async () => {
    const { env, u } = await setup({ text: ['Weather forecast for tomorrow'], logos: [] });
    const r = await post(env, u, 'v1', frames(2));
    assert.deepEqual([r.status, r.body.mentions, r.body.framesWithText], [200, 0, 2]);
    const clients = [{ id: 'a', name: 'Maybank', watchlist: JSON.stringify({ include: ['Maybank'], exclude: ['Maybank Foundation'], competitors: [] }) }];
    assert.deepEqual(findScreenMentions([{ t: 5, seen: ['MAYBANK logo'] }, { t: 15, seen: ['Maybank Foundation gala'] }, { t: 25, seen: [] }], clients).map((m) => m.startSec), [5]);
});

test('the screen takes frames from a video after the clip is added, tells the person what it found and what it cannot, and marks on-screen mentions', () => {
    const tsx = read('../index.tsx'), view = tsx.slice(tsx.indexOf('async function renderAudioView()'), tsx.indexOf('/** Renders Due Diligence: Entity Vetting View */'));
    for (const t of [/await extractFrames\(file\)/, /\/api\/audio-frames\?id=/, /Looking at the video…/, /seen on screen\./, /m\.via === 'screen'/, /On screen<\/span>/, /six still frames/, /not rated/, /something shown between them is missed/]) assert.match(view, t);
    assert.match(read('../audio-view.ts'), /m\.via !== 'screen'/, 'what was seen is never highlighted in the words');
});
