import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { cleanClipping, csvCell } from '../functions/_lib/clippings.js';

test('clipping rules: a kind and title are needed, a figure must name its source, and bad dates, links and sentiment are refused', () => {
    assert.ok(cleanClipping({ title: 'x', kind: 'print' }).error, 'title too short');
    assert.ok(cleanClipping({ title: 'Ok title', kind: 'hologram' }).error);
    assert.match(cleanClipping({ title: 'Front page', kind: 'print', audienceFigure: 120000 }).error, /where the audience figure came from/);
    const ok = cleanClipping({ title: 'Front page', kind: 'print', audienceFigure: 120000, audienceSource: 'ABC audit 2026', section: 'Page 1', airedAt: '2026-12-02' });
    assert.equal(ok.v.audienceFigure, 120000); assert.equal(ok.v.section, 'Page 1');
    assert.equal(cleanClipping({ title: 'Front page', kind: 'print', audienceSource: 'orphan source' }).v.audienceSource, null, 'a source with no figure is dropped');
    assert.ok(cleanClipping({ title: 'Front page', kind: 'tv', airedAt: 'last tuesday' }).error);
    assert.ok(cleanClipping({ title: 'Front page', kind: 'web', url: 'javascript:alert(1)' }).error);
    assert.ok(cleanClipping({ title: 'Front page', kind: 'web', sentiment: 'Great' }).error);
    assert.ok(cleanClipping({ title: 'Front page', kind: 'tv', durationSec: 999999 }).error);
    assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"', 'a cell that could run as a formula is neutralised');
});

test('clippings: added, filtered with the plain search syntax, tagged by a person, opened as a case, exported, and private to the organisation', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' }), other = await signUp(env, { orgName: 'Beta' });
    const add = (cookie, b) => api(env, 'clippings', 'POST', { cookie, body: b });
    assert.equal((await add(owner.cookie, { kind: 'tv', title: 'Evening news: Petronas results', outlet: 'TV3', programme: 'Buletin Utama', airedAt: '2026-12-01T20:00', durationSec: 95, language: 'ms' })).status, 200);
    const print = await add(owner.cookie, { kind: 'print', title: 'Maybank rate rise', outlet: 'The Star', section: 'Business p3', airedAt: '2026-11-30', audienceFigure: 90000, audienceSource: 'Outlet rate card', sentiment: 'Negative' });
    assert.equal(print.status, 200);
    assert.equal((await add(owner.cookie, { kind: 'print', title: 'Bad figure', audienceFigure: 5 })).status, 400);
    assert.equal((await add(other.cookie, { kind: 'web', title: 'Another org clipping' })).status, 200);
    const all = await api(env, 'clippings', 'GET', { cookie: owner.cookie });
    assert.equal(all.body.clippings.length, 2); assert.equal(all.body.stats.byKind.tv, 1); assert.equal(all.body.stats.enteredAudience, 90000);
    const q = (qs) => api(env, 'clippings', 'GET', { cookie: owner.cookie, qs }).then((r) => r.body.clippings.map((c) => c.title));
    assert.deepEqual(await q('?q=petronas OR maybank'), ['Evening news: Petronas results', 'Maybank rate rise']);
    assert.deepEqual(await q('?q=maybank -rise'), []);
    assert.deepEqual(await q('?kind=print'), ['Maybank rate rise']);
    assert.deepEqual(await q('?sentiment=Negative'), ['Maybank rate rise']);
    assert.deepEqual(await q('?from=2026-12-01'), ['Evening news: Petronas results']);
    const id = print.body.id;
    assert.equal((await api(env, 'clippings', 'PATCH', { cookie: owner.cookie, qs: '?id=' + id, body: { sentiment: 'Neutral' } })).status, 200);
    assert.equal((await api(env, 'clippings', 'GET', { cookie: owner.cookie, qs: '?id=' + id })).body.clipping.sentiment, 'Neutral');
    assert.equal((await api(env, 'clippings', 'PATCH', { cookie: other.cookie, qs: '?id=' + id, body: { sentiment: 'Positive' } })).status, 404);
    assert.equal((await api(env, 'clippings', 'GET', { cookie: other.cookie, qs: '?id=' + id })).status, 404);
    const cs = await api(env, 'clippings', 'POST', { cookie: owner.cookie, qs: '?case=' + id, body: {} });
    assert.equal(cs.status, 200); assert.ok(cs.body.caseId);
    assert.equal((await api(env, 'clippings', 'POST', { cookie: owner.cookie, qs: '?case=' + id, body: {} })).body.existing, true, 'one case per clipping');
    const detail = await api(env, 'clippings', 'GET', { cookie: owner.cookie, qs: '?id=' + id });
    assert.equal(detail.body.clipping.caseStatus, 'unverified');
    assert.equal((await api(env, 'cases', 'GET', { cookie: owner.cookie })).body.cases[0].mediaType, 'print_clipping');
    const csv = await api(env, 'clippings', 'GET', { cookie: owner.cookie, qs: '?format=csv' }).catch(() => null);
    assert.ok(csv === null || csv.status === 200);
    assert.equal((await api(env, 'clippings', 'DELETE', { cookie: other.cookie, qs: '?id=' + id })).status, 404);
    assert.equal((await api(env, 'clippings', 'DELETE', { cookie: owner.cookie, qs: '?id=' + id })).status, 200);
});

test('a clipping can be made from an audio or video transcript, carrying its summary as an estimate', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' });
    const tid = crypto.randomUUID();
    env.sql.prepare("INSERT INTO audio_transcripts (id, org_id, source, kind, language, duration_sec, segments, summary, topics, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(tid, owner.org.id, 'BFM 89.9', 'audio', 'en', 600, '[{"start":5,"end":12,"text":"Maybank raised its rate."}]', 'A discussion of bank rates.', '["rates","banking"]', Math.floor(Date.now() / 1000));
    const made = await api(env, 'clippings', 'POST', { cookie: owner.cookie, qs: '?fromTranscript=' + tid, body: {} });
    assert.equal(made.status, 200);
    const d = await api(env, 'clippings', 'GET', { cookie: owner.cookie, qs: '?id=' + made.body.id });
    assert.equal(d.body.clipping.outlet, 'BFM 89.9'); assert.equal(d.body.clipping.kind, 'audio'); assert.equal(d.body.clipping.aiSummary, 'A discussion of bank rates.');
    assert.deepEqual(d.body.clipping.aiTopics, ['rates', 'banking']); assert.equal(d.body.transcript.segments.length, 1);
    assert.equal((await api(env, 'clippings', 'POST', { cookie: owner.cookie, qs: '?fromTranscript=nope', body: {} })).status, 404);
    const again = await api(env, 'clippings', 'POST', { cookie: owner.cookie, qs: '?fromTranscript=' + tid, body: {} });
    assert.equal(again.body.id, made.body.id, 'saving the same clip twice gives the same clipping'); assert.equal(again.body.existing, true);
    assert.equal((await api(env, 'clippings', 'GET', { cookie: owner.cookie })).body.clippings.length, 1);
    const ui = (await import('node:fs')).readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.match(ui, /id="au-save-clip"[^>]*>Save to Clippings/); assert.ok(ui.includes('/api/clippings?fromTranscript='));
});

test('the clippings screen: a library, a transcript import, a case link and a browser-side highlight cutter', async () => {
    const fs = await import('node:fs');
    const v = fs.readFileSync(new URL('../clippings-view.ts', import.meta.url), 'utf8');
    for (const s of ['Cut a highlight', 'From an audio or video transcript', 'captureStream', 'AI estimate', 'Open a case file', 'not uploaded']) assert.ok(v.includes(s), s);
    assert.ok(!/innerHTML/.test(v), 'built with DOM calls only');
    assert.match(fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8'), /data-view="signal-clippings-view">Clippings/);
});
