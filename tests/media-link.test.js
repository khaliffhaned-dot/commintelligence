import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, bizSignUp, site } from './helpers.js';
import { ROUTES } from '../functions/api/v1/_registry.js';
import * as mw from '../functions/api/_middleware.js';
import { checkMediaUrl, fetchMedia, PLATFORM_MESSAGE } from '../functions/_lib/media-link.js';

const SEGMENTS = [{ start: 0, end: 10, text: 'Good morning.' }, { start: 10, end: 30, text: 'Maybank announced record profits today.' }];
const bucket = () => { const m = new Map(); return { m, put: async (k, v) => { m.set(k, Buffer.from(v)); }, delete: async (k) => { m.delete(k); }, head: async () => null, get: async () => null }; };
const reply = (bytes, type = 'audio/mpeg', extra = {}) => () => new Response(bytes, { status: 200, headers: { 'content-type': type, ...extra } });

test('checkMediaUrl: only a public https link; video-site pages and private addresses are refused with a clear reason', () => {
    assert.ok(checkMediaUrl('https://cdn.example.com/episode.mp3').url);
    for (const bad of ['http://example.com/a.mp3', 'https://user:pw@example.com/a.mp3', 'https://example.com:8443/a.mp3', 'https://localhost/a.mp3', 'https://127.0.0.1/a.mp3', 'https://10.0.0.5/a.mp3', 'https://[::1]/a.mp3', 'https://intranet/a.mp3', 'https://printer.local/a.mp3', 'not a link']) {
        assert.ok(checkMediaUrl(bad).error, bad);
    }
    for (const page of ['https://www.youtube.com/watch?v=abc', 'https://youtu.be/abc', 'https://www.facebook.com/x/videos/1', 'https://vm.tiktok.com/abc', 'https://x.com/a/status/1']) assert.equal(checkMediaUrl(page).error, PLATFORM_MESSAGE, page);
});

test('fetchMedia: reads a direct audio file, takes the type from the response or the file name, and stops at the size limit', async () => {
    const ok = await fetchMedia('https://cdn.example.com/a.mp3', { max: 1000, fetchFn: reply(Buffer.from('abcdef')) });
    assert.equal(ok.type, 'audio/mpeg'); assert.equal(ok.bytes.length, 6); assert.equal(ok.host, 'cdn.example.com');
    const byName = await fetchMedia('https://cdn.example.com/talk.m4a', { max: 1000, fetchFn: reply(Buffer.from('x'), 'application/octet-stream') });
    assert.equal(byName.type, 'audio/mp4');
    await assert.rejects(fetchMedia('https://cdn.example.com/a.mp3', { max: 4, fetchFn: reply(Buffer.from('abcdefgh'), 'audio/mpeg') }), /too large/);
    await assert.rejects(fetchMedia('https://cdn.example.com/a.mp3', { max: 4, fetchFn: reply(Buffer.from('ab'), 'audio/mpeg', { 'content-length': '9999' }) }), /too large/);
    await assert.rejects(fetchMedia('https://cdn.example.com/page', { max: 1000, fetchFn: reply('<html>', 'text/html') }), /not an audio or video file/);
    await assert.rejects(fetchMedia('https://cdn.example.com/a.mp3', { max: 1000, fetchFn: () => new Response('no', { status: 403 }) }), /does not allow/);
});

test('fetchMedia: a redirect is followed only to another public https address', async () => {
    let n = 0;
    const toPublic = (url) => (n++ === 0 ? new Response(null, { status: 302, headers: { location: 'https://files.example.org/real.mp3' } }) : new Response(Buffer.from('ok'), { headers: { 'content-type': 'audio/mpeg' } }));
    assert.equal((await fetchMedia('https://short.example.com/x', { max: 100, fetchFn: toPublic })).host, 'files.example.org');
    for (const loc of ['http://files.example.org/a.mp3', 'https://127.0.0.1/a.mp3', 'https://www.youtube.com/watch?v=1']) {
        await assert.rejects(fetchMedia('https://short.example.com/x', { max: 100, fetchFn: () => new Response(null, { status: 302, headers: { location: loc } }) }), (e) => /./.test(e.message), loc);
    }
});

test('the audio API takes a link: fetched, transcribed, mentions found, stored; a video-site page and a bad file are refused before any AI call', async () => {
    const calls = [];
    const ai = { run: async (model) => { calls.push(model); return model.includes('whisper') ? { text: 'x', segments: SEGMENTS } : { response: JSON.stringify({ items: [{ i: 0, sentiment: 'Positive', confidence: 0.9 }] }) }; } };
    const env = makeEnv({ ai, extra: { REPORTS: bucket() } });
    const u = await bizSignUp(env, { orgName: 'Radio Agency' });
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    const post = async (qs) => {
        const request = new Request('https://app.example.com/api/audio' + qs, { method: 'POST', headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'CF-Connecting-IP': '10.5.5.' + Math.floor(Math.random() * 200) } });
        const data = {};
        const res = await mw.onRequest({ request, env, data, next: () => ROUTES['/api/audio'].onRequestPost({ request, env, data }) });
        return { status: res.status, body: await res.json() };
    };
    const real = globalThis.fetch;
    try {
        globalThis.fetch = async (url) => (String(url).endsWith('.mp3') ? new Response(Buffer.from('fake-audio'), { headers: { 'content-type': 'audio/mpeg' } }) : new Response('<html>', { headers: { 'content-type': 'text/html' } }));
        const yt = await post('?url=' + encodeURIComponent('https://www.youtube.com/watch?v=abc'));
        assert.equal(yt.status, 400); assert.equal(yt.body.error, PLATFORM_MESSAGE);
        const page = await post('?url=' + encodeURIComponent('https://news.example.com/story'));
        assert.equal(page.status, 400); assert.match(page.body.error, /not an audio or video file/);
        assert.equal(calls.length, 0, 'nothing was sent to an AI model');
        const ok = await post('?url=' + encodeURIComponent('https://cdn.example.com/bfm.mp3') + '&language=en');
        assert.equal(ok.status, 200); assert.equal(ok.body.mentions, 1);
        const list = await api(env, 'audio', 'GET', { cookie: u.cookie });
        assert.equal(list.body.transcripts[0].source, 'cdn.example.com', 'with no source given, the site name is used');
        assert.ok(calls.some((m) => m.includes('whisper')));
    } finally { globalThis.fetch = real; }
});

test('the screen has a link box that calls the audio API with the link, and says video-site pages are not files', () => {
    const ui = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.ok(ui.includes('id="au-link"') && ui.includes('id="au-link-go"') && ui.includes('/api/audio?url='));
    assert.match(ui, /YouTube, Facebook, TikTok or similar is not a file/);
});
