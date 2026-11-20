import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { onRequestPost, onRequestGet, VIDEO_TYPES, MAX_VIDEO_BYTES } from '../functions/api/audio-file.js';

const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
const data = { auth: { org: { id: 'org1' } } };
const mk = (row) => { const puts = [], updates = []; const env = {
    REPORTS: { put: async (k, b, o) => puts.push([k, b.length, o.httpMetadata.contentType]) },
    DB: { prepare: (sql) => ({ bind: (...a) => ({ first: async () => row, run: async () => updates.push([sql, a]) }) }) } };
    return { env, puts, updates }; };
const post = (env, type, body, q = '?id=t1') => onRequestPost({ request: new Request('https://x/api/audio-file' + q, { method: 'POST', headers: { 'Content-Type': type }, body }), env, data });

test('a video clip keeps its video: owner only, video types only, size capped, stored under the organisation', async () => {
    assert.equal(MAX_VIDEO_BYTES, 50 * 1024 * 1024);
    assert.ok(VIDEO_TYPES.includes('video/mp4'));
    const ok = mk({ id: 't1', kind: 'video' });
    assert.equal((await post(ok.env, 'video/mp4', new Uint8Array(100))).status, 200);
    assert.match(ok.puts[0][0], /^org1\/video\//);
    assert.match(ok.updates[0][0], /UPDATE audio_transcripts SET video_key = \? WHERE id = \? AND org_id = \?/);
    assert.equal((await post(mk({ id: 't1', kind: 'video' }).env, 'audio/mpeg', new Uint8Array(5))).status, 415);
    assert.equal((await post(mk(null).env, 'video/mp4', new Uint8Array(5))).status, 404, 'not this organisation\'s clip');
    assert.equal((await post(mk({ id: 't1', kind: 'audio' }).env, 'video/mp4', new Uint8Array(5))).status, 404, 'an audio clip has no video');
    assert.equal((await post(ok.env, 'video/mp4', new Uint8Array(5), '')).status, 400);
    const none = await onRequestGet({ request: new Request('https://x/api/audio-file?id=t1&video=1'), env: mk({ audio_key: 'org1/audio/t1', video_key: null }).env, data });
    assert.equal(none.status, 404, 'no video kept: the video address is not found');
});

test('the clip view plays the video when one was kept, and the upload sends it after the sound', () => {
    assert.match(app, /t\.hasVideo \? `<video id="au-el" class="au-video" controls playsinline/);
    assert.match(app, /await apiFetch\(`\/api\/audio-file\?id=\$\{encodeURIComponent\(out\.id\)\}`, \{ method: 'POST'/);
});
