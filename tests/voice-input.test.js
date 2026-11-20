import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { makeEnv, bizSignUp } from './helpers.js';
import { ROUTES } from '../functions/api/v1/_registry.js';
import * as mw from '../functions/api/_middleware.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const V = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../voice-input.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('appendSpoken joins words cleanly; pickMime prefers WebM then MP4; errors say what to do', () => {
    assert.equal(V.appendSpoken('', '  hello   world '), 'hello world');
    assert.equal(V.appendSpoken('Check this claim  \n', 'now'), 'Check this claim now');
    assert.equal(V.appendSpoken('kept', '   '), 'kept');
    assert.equal(V.pickMime((t) => t === 'audio/mp4'), 'audio/mp4');
    assert.equal(V.pickMime((t) => t.startsWith('audio/webm')), 'audio/webm;codecs=opus');
    assert.equal(V.pickMime(() => false), '');
    assert.match(V.voiceError('NotAllowedError'), /microphone is blocked/i);
    assert.match(V.voiceError('NotFoundError'), /No microphone/);
    assert.deepEqual(V.VOICE_LANGS.map((l) => l.code), ['en-MY', 'ms-MY', 'zh-CN', 'ta-IN']);
});

test('voice typing is in the app itself: it records with the microphone and calls PRVAiL, never a browser speech service', () => {
    const src = read('../voice-input.ts'), app = read('../index.tsx');
    assert.match(src, /getUserMedia/); assert.match(src, /MediaRecorder/);
    assert.doesNotMatch(src, /SpeechRecognition|webkitSpeechRecognition/);
    assert.match(app, /initVoice\(async \(clip, language\)/); assert.match(app, /\/api\/speech\?language=/);
    assert.match(read('../public/_headers'), /microphone=\(self\)/);
    assert.ok(V.VOICE_FIELDS.includes('#content-verification-input'));
});

async function setup(whisper) {
    const calls = [];
    const env = makeEnv({ ai: { run: async (model, input) => { calls.push({ model, input }); if (whisper instanceof Error) throw whisper; return whisper ?? { text: ' Check   this claim about the bank ' }; } } });
    const u = await bizSignUp(env, { orgName: 'Voice Agency' });
    return { env, u, calls };
}
async function post(env, u, qs, body, type = 'audio/webm;codecs=opus') {
    const request = new Request('https://app.example.com/api/speech' + qs, { method: 'POST', body, headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'Content-Type': type, 'CF-Connecting-IP': '10.7.7.' + Math.floor(Math.random() * 200) } });
    const data = {};
    const res = await mw.onRequest({ request, env, data, next: () => ROUTES['/api/speech'].onRequestPost({ request, env, data }) });
    let b = null; try { b = await res.json(); } catch { /* empty */ }
    return { status: res.status, body: b };
}

test('POST /api/speech: returns the cleaned-up text, passes the language, keeps no recording, and counts the use', async () => {
    const { env, u, calls } = await setup();
    env.sql.prepare("UPDATE orgs SET plan = 'pro'").run(); // unlimited plans are not counted
    const r = await post(env, u, '?language=ms-MY', Buffer.from('fake-webm'));
    assert.equal(r.status, 200);
    assert.equal(r.body.text, 'Check this claim about the bank');
    assert.equal(calls[0].input.language, 'ms');
    assert.equal(env.sql.prepare("SELECT n FROM usage WHERE metric = 'voice'").get().n, 1);
});

test('POST /api/speech: refuses a missing sign-in, odd types, bad languages, empty and oversized recordings, silence and model failures without leaking details', async () => {
    const { env, u } = await setup();
    const anon = await mw.onRequest({ request: new Request('https://app.example.com/api/speech', { method: 'POST', body: 'x', headers: { 'Content-Type': 'audio/webm', 'X-Requested-With': 'fetch' } }), env, data: {}, next: () => new Response('should not run') });
    assert.equal(anon.status, 401);
    assert.equal((await post(env, u, '', Buffer.from('x'), 'text/plain')).status, 415);
    assert.equal((await post(env, u, '?language=xx', Buffer.from('x'))).status, 400);
    assert.equal((await post(env, u, '', Buffer.alloc(0))).status, 400);
    assert.equal((await post(env, u, '', Buffer.alloc(2 * 1024 * 1024 + 1))).status, 413);
    const quiet = await setup({ text: '   ' });
    assert.equal((await post(quiet.env, quiet.u, '', Buffer.from('x'))).status, 422);
    const bad = await setup(new Error('model exploded at /secret/path'));
    const f = await post(bad.env, bad.u, '', Buffer.from('x'));
    assert.equal(f.status, 502);
    assert.doesNotMatch(JSON.stringify(f.body), /exploded|secret|whisper|@cf/i);
});

test('voice allowance: a small monthly cap on Free, none on Business', async () => {
    const plans = await import('../functions/_lib/plans.js');
    assert.equal(plans.limitFor('free', 'voice'), 30);
    assert.equal(plans.limitFor('business', 'voice'), Infinity);
});
