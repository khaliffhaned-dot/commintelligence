import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { api, makeEnv, bizSignUp } from './helpers.js';
import { ROUTES } from '../functions/api/v1/_registry.js';
import * as mw from '../functions/api/_middleware.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const A = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../audio-view.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const NOW = Math.floor(Date.now() / 1000);

const bucket = () => { const m = new Map(); return { m,
    head: async (k) => (m.has(k) ? { size: m.get(k).length, httpMetadata: { contentType: 'audio/mpeg' } } : null),
    get: async (k, o) => { if (!m.has(k)) return null; const b = m.get(k); const part = o && o.range ? b.slice(o.range.offset, o.range.offset + o.range.length) : b; return { body: part }; } }; };
async function setup() {
    const env = makeEnv({ extra: { REPORTS: bucket() } });
    const u = await bizSignUp(env, { orgName: 'Radio Agency' });
    const o = await bizSignUp(env, { orgName: 'Other Agency' });
    const key = `${u.org.id}/audio/t1`;
    env.REPORTS.m.set(key, Buffer.from('0123456789'));
    env.sql.prepare('INSERT INTO audio_transcripts (id, org_id, source, language, duration_sec, segments, audio_key, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run('t1', u.org.id, 'Bernama Radio', 'en', 120, JSON.stringify([{ start: 0, text: 'Good morning.' }, { start: 20, text: 'Maybank reported strong profits today.' }, { start: 60, text: 'Customers complained about Maybank outages.' }]), key, NOW);
    env.sql.prepare('INSERT INTO audio_transcripts (id, org_id, source, language, duration_sec, segments, created_at) VALUES (?,?,?,?,?,?,?)').run('t2', o.org.id, 'Secret FM', 'en', 30, '[]', NOW);
    const ins = env.sql.prepare('INSERT INTO audio_mentions (id, org_id, transcript_id, entity, context, start_sec, sentiment, confidence) VALUES (?,?,?,?,?,?,?,?)');
    ins.run('m2', u.org.id, 't1', 'Maybank', 'complained about Maybank outages', 61, 'Negative', 0.8);
    ins.run('m1', u.org.id, 't1', 'Maybank', 'reported strong profits', 22, 'Positive', 0.9);
    ins.run('mx', o.org.id, 't2', 'Secret Brand', 'x', 5, 'Positive', 0.5);
    return { env, u, o };
}
const raw = async (env, u, qs, headers = {}) => {
    const request = new Request('https://app.example.com/api/audio-file' + qs, { headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'CF-Connecting-IP': '10.7.7.7', ...headers } });
    const data = {};
    return mw.onRequest({ request, env, data, next: () => ROUTES['/api/audio-file'].onRequestGet({ request, env, data }) });
};

test('audio API: the list and one clip, mentions in time order, and nothing from another organisation', async () => {
    const { env, u, o } = await setup();
    const list = await api(env, 'audio', 'GET', { cookie: u.cookie });
    assert.deepEqual(list.body.transcripts.map((t) => [t.id, t.source, t.mentions, t.hasAudio]), [['t1', 'Bernama Radio', 2, true]]);
    const one = await api(env, 'audio', 'GET', { cookie: u.cookie, qs: '?id=t1' });
    assert.deepEqual(one.body.mentions.map((m) => [m.id, m.startSec, m.sentiment]), [['m1', 22, 'Positive'], ['m2', 61, 'Negative']]);
    assert.equal(one.body.transcript.segments.length, 3);
    assert.equal(one.body.transcript.durationSec, 120);
    assert.equal((await api(env, 'audio', 'GET', { cookie: u.cookie, qs: '?id=t2' })).status, 404, 'not another organisation\'s clip');
    assert.doesNotMatch(JSON.stringify((await api(env, 'audio', 'GET', { cookie: o.cookie })).body), /Bernama|Maybank/);
    assert.equal((await api(env, 'audio', 'GET', {})).status, 401);
});

test('audio file: streamed to the signed-in owner only, whole or by Range for seeking; other organisations, missing files and bad ranges are refused', async () => {
    const { env, u, o } = await setup();
    const whole = await raw(env, u, '?id=t1');
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get('Accept-Ranges'), 'bytes');
    assert.equal(whole.headers.get('Content-Type'), 'audio/mpeg');
    assert.equal(whole.headers.get('Cache-Control'), 'private, no-store');
    const part = await raw(env, u, '?id=t1', { Range: 'bytes=2-5' });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('Content-Range'), 'bytes 2-5/10');
    assert.equal(Buffer.from(await part.arrayBuffer()).toString(), '2345');
    assert.equal((await raw(env, u, '?id=t1', { Range: 'bytes=7-' })).headers.get('Content-Range'), 'bytes 7-9/10');
    assert.equal((await raw(env, u, '?id=t1', { Range: 'bytes=50-60' })).status, 416);
    assert.equal((await raw(env, o, '?id=t1')).status, 404, 'another organisation cannot reach it');
    assert.equal((await raw(env, u, '?id=nope')).status, 404);
    assert.equal((await raw(env, u, '')).status, 400);
});

test('helpers: time, seeking, ticks, the sentiment ribbon, the active line and where mentions are highlighted', () => {
    const { fmtTime, seekBy, ticks, ribbon, activeSegment, splitSegment, filterMentions, mentionLabel, SENTIMENT_MARK } = A;
    assert.deepEqual([fmtTime(0), fmtTime(65), fmtTime(3725), fmtTime(-3), fmtTime(NaN)], ['0:00', '1:05', '1:02:05', '0:00', '0:00']);
    assert.deepEqual([seekBy(10, 5, 120), seekBy(3, -5, 120), seekBy(118, 5, 120)], [15, 0, 120]);
    const ms = [{ id: 'a', entity: 'Maybank', startSec: 30, sentiment: 'Positive' }, { id: 'b', entity: 'Maybank', startSec: 90, sentiment: 'Negative' }];
    assert.deepEqual(ticks(120, ms).map((t) => [t.id, t.pct]), [['a', 25], ['b', 75]]);
    assert.deepEqual(ticks(0, ms), []);
    const r = ribbon(120, ms, 12, 20);
    assert.equal(r.length, 12);
    assert.deepEqual([r[0].sentiment, r[3].sentiment, r[4].sentiment, r[9].sentiment, r[11].sentiment], [null, 'Positive', 'Positive', 'Negative', null], 'empty where nothing was said, and held for a while after a mention');
    const segs = [{ start: 0, text: 'Hello.' }, { start: 20, text: 'Maybank reported profits.' }, { start: 60, text: 'Outages hit Maybank customers.' }];
    assert.deepEqual([activeSegment(segs, -1), activeSegment(segs, 0), activeSegment(segs, 25), activeSegment(segs, 999)], [-1, 0, 1, 2]);
    const p = splitSegment(segs[2], 2, segs, [{ id: 'c', entity: 'maybank', startSec: 61, sentiment: 'Negative' }]);
    assert.deepEqual(p.map((x) => [x.text, !!x.mention]), [['Outages hit ', false], ['Maybank', true], [' customers.', false]], 'case-insensitive, original spelling kept');
    assert.deepEqual(splitSegment(segs[0], 0, segs, ms).map((x) => x.text), ['Hello.'], 'a mention outside the segment is not highlighted in it');
    assert.equal(filterMentions(ms, 'Negative').length, 1);
    assert.equal(filterMentions(ms, 'all').length, 2);
    assert.equal(mentionLabel(ms[1]), 'Maybank, negative, at 1:30');
    assert.deepEqual(Object.values(SENTIMENT_MARK).map((m) => m.symbol), ['▲', '●', '▼'], 'a symbol as well as a colour');
});

test('the screen: in the Monitor menu, loads clips and one clip, a native audio player with seek, speed and keyboard control, a ribbon with ticks, highlighted mentions, filters, the honest note, and all the states', () => {
    const tsx = read('../index.tsx'), css = read('../index.css');
    assert.match(tsx, /data-view="signal-audio-view">Audio Coverage<\/a>/);
    assert.match(tsx, /<div id="signal-audio-view" class="view view-hidden"><\/div>/);
    assert.match(tsx, /'signal-audio-view': renderAudioView/);
    const view = tsx.slice(tsx.indexOf('async function renderAudioView('), tsx.indexOf('/** Renders Due Diligence: Entity Vetting View */'));
    for (const t of [/apiFetch\('\/api\/audio'\)/, /\/api\/audio\?id=/, /\/api\/audio-file\?id=/, /<audio id="au-el" preload="metadata"/, /data-speed=/, /aria-label="Play"|aria-label="\$\{/, /type="range"/, /ArrowLeft|ArrowRight/, /e\.key === ' '/, /class="au-ribbon"/, /data-tick=/, /<mark|class="au-mention/, /tabindex="0"/, /prefers-reduced-motion/, /AI estimate/, /No audio coverage yet/, /No brand mentions detected in this clip/, /Try again/, /data-filter=/]) assert.match(view, t);
    assert.doesNotMatch(view, /llama|qwen|whisper|@cf\//i, 'no model on screen');
    assert.match(css, /\.au-layout \{/);
});

test('the screen can add and delete a clip: an upload card with file, source and language, size and source checks before sending, and a confirmed delete', () => {
    const tsx = read('../index.tsx');
    const view = tsx.slice(tsx.indexOf('async function renderAudioView('), tsx.indexOf('/** Renders Due Diligence: Entity Vetting View */'));
    for (const t of [/id="au-add"/, /id="au-file" type="file" accept="\$\{opts\.videoOnly \? 'video\/\*' : 'audio\/\*,video\/\*'\}"/, /id="au-source"/, /id="au-lang"/, /file\.size > MAX_UPLOAD_BYTES/, /\/api\/audio\?source=\$\{encodeURIComponent\(src\)\}&language=/, /method: 'POST', headers: \{ 'Content-Type': type \}, body: payload/, /Transcribing… this can take a minute/, /id="au-delete"/, /showConfirmationModal\('Delete this clip/, /method: 'DELETE'/]) assert.match(view, t);
    assert.doesNotMatch(view, /whisper|llama|@cf\//i);
});
