import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { api, makeEnv, bizSignUp, site } from './helpers.js';
import { ROUTES } from '../functions/api/v1/_registry.js';
import * as mw from '../functions/api/_middleware.js';
import { summarizeClip } from '../functions/_lib/audio.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const X = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../media-extract.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const { downsample, toMono, encodeWav, isVideoFile, MAX_CLIP_SECONDS, MAX_UPLOAD_BYTES, TARGET_RATE } = X;

test('sound from a video: mono mix, averaging down to 16 kHz, a valid 16-bit WAV, and a longest clip that really fits the upload limit', () => {
    assert.deepEqual([...toMono([new Float32Array([1, 0, -1]), new Float32Array([0, 1, -1])])], [0.5, 0.5, -1]);
    assert.deepEqual([...downsample(new Float32Array([1, 3, 5, 7]), 4, 2)], [2, 6]);
    const same = new Float32Array([1, 2]);
    assert.equal(downsample(same, 16000, 48000), same, 'never upsampled');
    const wav = encodeWav(new Float32Array([0, 1, -1, 2]), 16000), v = new DataView(wav.buffer);
    assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
    assert.equal(String.fromCharCode(...wav.slice(8, 12)), 'WAVE');
    assert.deepEqual([wav.length, v.getUint32(4, true), v.getUint16(20, true), v.getUint16(22, true), v.getUint32(24, true), v.getUint16(34, true), v.getUint32(40, true)], [52, 44, 1, 1, 16000, 16, 8]);
    assert.deepEqual([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true), v.getInt16(50, true)], [0, 32767, -32768, 32767], 'clipped, not wrapped');
    assert.ok(44 + MAX_CLIP_SECONDS * TARGET_RATE * 2 <= MAX_UPLOAD_BYTES, 'the longest clip fits');
    assert.ok(MAX_CLIP_SECONDS >= 240 && MAX_CLIP_SECONDS < 270, 'about four minutes');
    assert.deepEqual([isVideoFile({ type: 'video/mp4' }), isVideoFile({ name: 'x.MOV' }), isVideoFile({ type: 'audio/mpeg', name: 'x.mp3' })], [true, true, false]);
});

const bucket = () => { const m = new Map(); return { m, put: async (k, v) => { m.set(k, Buffer.from(v)); }, delete: async (k) => { m.delete(k); }, head: async (k) => (m.has(k) ? { size: m.get(k).length } : null), get: async (k) => (m.has(k) ? { body: m.get(k) } : null) }; };
const SEG = [{ start: 0, end: 10, text: 'Maybank launched a new savings account.' }, { start: 10, end: 20, text: 'Customers praised the low fees.' }];
async function run(summaryReply) {
    const ai = { run: async (model, input) => {
        if (model.includes('whisper')) return { text: 'x', segments: SEG };
        const q = JSON.stringify(input);
        if (q.includes('Summarise this')) { if (summaryReply instanceof Error) throw summaryReply; return { response: JSON.stringify(summaryReply) }; }
        return { response: JSON.stringify({ items: [{ i: 0, sentiment: 'Positive', confidence: 0.8 }] }) };
    } };
    const env = makeEnv({ ai, extra: { REPORTS: bucket() } });
    const u = await bizSignUp(env, { orgName: 'Video Agency' });
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    const request = new Request('https://app.example.com/api/audio?source=TV3%20News&kind=video', { method: 'POST', body: Buffer.from('wav'), headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'Content-Type': 'audio/wav', 'CF-Connecting-IP': '10.5.5.5' } });
    const data = {};
    const res = await mw.onRequest({ request, env, data, next: () => ROUTES['/api/audio'].onRequestPost({ request, env, data }) });
    return { env, u, res: await res.json(), status: res.status };
}

test('a video clip goes through the audio pipeline: stored as a video, mentions rated, and a summary and topics kept; the list and the clip both say it is a video', async () => {
    const { env, u, res, status } = await run({ summary: 'Maybank launched a savings account that customers liked.', topics: ['Banking', 'Savings', '  ', 'Fees'] });
    assert.equal(status, 200);
    const one = await api(env, 'audio', 'GET', { cookie: u.cookie, qs: '?id=' + res.id });
    assert.equal(one.body.transcript.kind, 'video');
    assert.equal(one.body.transcript.summary, 'Maybank launched a savings account that customers liked.');
    assert.deepEqual(one.body.transcript.topics, ['Banking', 'Savings', 'Fees']);
    assert.deepEqual(one.body.mentions.map((m) => [m.entity, m.sentiment]), [['Maybank', 'Positive']]);
    const list = await api(env, 'audio', 'GET', { cookie: u.cookie });
    assert.equal(list.body.transcripts[0].kind, 'video');
    assert.doesNotMatch(JSON.stringify([one.body, list.body]), /whisper|llama|@cf\//i, 'no model is named');
});

test('if the summary cannot be written the clip is still kept; summarizeClip tidies what the AI returns and gives up cleanly', async () => {
    const { env, u, res, status } = await run(new Error('summary down'));
    assert.equal(status, 200);
    const t = (await api(env, 'audio', 'GET', { cookie: u.cookie, qs: '?id=' + res.id })).body.transcript;
    assert.deepEqual([t.summary, t.topics], [null, []]);
    const ai = { run: async () => ({ response: JSON.stringify({ summary: ' Two   sentences. ', topics: ['a', 'b', 'c', 'd', 'e', 'f'] }) }) };
    const s = await summarizeClip({ AI: ai }, SEG, 'o');
    assert.deepEqual([s.summary, s.topics.length], ['Two sentences.', 5]);
    assert.equal(await summarizeClip({}, SEG, 'o'), null);
});

test('the screen takes a video: the sound is read in the browser and only that is uploaded, with a clear note on what is and is not analysed', () => {
    const tsx = read('../index.tsx');
    const view = tsx.slice(tsx.indexOf('async function renderAudioView('), tsx.indexOf('/** Renders Due Diligence: Entity Vetting View */'));
    assert.match(tsx, /import \{ extractWav, extractFrames, isVideoFile, MAX_UPLOAD_BYTES \} from '\.\/media-extract';/);
    for (const t of [/accept="\$\{opts\.videoOnly \? 'video\/\*' : 'audio\/\*,video\/\*'\}"/, /const video = isVideoFile\(file\)/, /await extractWav\(file\)/, /type = 'audio\/wav'/, /video \? '&kind=video' : ''/, /Reading the sound from the video…/, /the video itself is not uploaded/, /on-screen text and logos/, /About this clip/, /written by AI from the transcript/, /c\.kind === 'video' \? 'Video · '/]) assert.match(view, t);
});
