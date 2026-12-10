import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildVisual, normaliseFrame, FRAME_ANALYSIS_PROMPT, RISK_CHECKS } from '../functions/_lib/video-visual.js';
import { api, makeEnv, bizSignUp } from './helpers.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1]).toString('base64');
const reading = (over = {}) => ({ description: 'A rally with flags.', text: ['VOTE NOW'], logos: ['Maybank'], people: 'Many people.', brandSafety: 'Safe',
    riskChecks: RISK_CHECKS.map((c) => ({ check: c, severity: 'None', details: 'Nothing seen.' })), ...over });

test('the frame prompt asks for the scene, text, logos, people, a rating and all eight checks', () => {
    for (const k of ['description', 'text', 'logos', 'people', 'brandSafety', 'riskChecks']) assert.ok(FRAME_ANALYSIS_PROMPT.includes(`"${k}"`), k);
    for (const c of RISK_CHECKS) assert.ok(FRAME_ANALYSIS_PROMPT.includes(c), c);
    assert.match(FRAME_ANALYSIS_PROMPT, /Never name a person/);
});

test('normaliseFrame accepts snake_case and odd severities, and invents nothing', () => {
    const f = normaliseFrame({ description: ' x ', risk_checks: [{ check: 'Political content', severity: 'severe', details: '' }], brand_safety: 'unsafe' });
    assert.deepEqual([f.description, f.brandSafety, f.riskChecks[0].severity, f.riskChecks[0].details], ['x', 'High-Risk', 'High', 'Nothing seen.']);
    assert.deepEqual(normaliseFrame(null), { description: '', text: [], logos: [], people: '', brandSafety: '', riskChecks: [] });
});

test('buildVisual keeps the worst reading of each check with its time, pools text, and rates the clip by its worst frame', () => {
    const risky = reading({ brandSafety: 'Neutral', text: ['vote now', 'SALE'], riskChecks: RISK_CHECKS.map((c) => ({ check: c, severity: c === 'Political content' ? 'High' : 'None', details: c === 'Political content' ? 'Party banner.' : 'Nothing seen.' })) });
    const v = buildVisual([{ t: 5, thumb: 'a', analysis: normaliseFrame(reading()) }, { t: 15, thumb: 'b', analysis: normaliseFrame(risky) }, { t: 25, analysis: null }]);
    assert.equal(v.framesRead, 3); assert.equal(v.framesAnalysed, 2);
    assert.equal(v.brandSafety, 'High-Risk'); assert.equal(v.worst, 'High'); assert.equal(v.flagged, 1);
    const pol = v.riskChecks.find((c) => c.check === 'Political content');
    assert.deepEqual([pol.severity, pol.t, pol.details], ['High', 15, 'Party banner.']);
    assert.equal(v.riskChecks.length, 8); assert.equal(v.riskChecks[0].check, 'Violence or harm', 'in the fixed order');
    assert.deepEqual(v.text, ['VOTE NOW', 'SALE']);
    assert.equal(buildVisual([{ t: 1, analysis: null }]), null, 'nothing is stored when no frame could be read');
    assert.equal(buildVisual([{ t: 1, analysis: normaliseFrame(reading()) }]).brandSafety, 'Safe');
});

test('frames endpoint stores the visual analysis with a small preview, and the clip returns it', async () => {
    const env = makeEnv({ ai: { run: async () => ({ response: JSON.stringify(reading({ riskChecks: RISK_CHECKS.map((c) => ({ check: c, severity: c === 'Racial sensitivity' ? 'Low' : 'None', details: 'x' })) })) }) } });
    const u = await bizSignUp(env, { orgName: 'Vid' });
    env.sql.prepare("INSERT INTO audio_transcripts (id, org_id, source, kind, language, duration_sec, segments, created_at) VALUES ('v1', ?, 'TV3', 'video', 'en', 60, '[]', 1)").run(u.org.id);
    const r = await api(env, 'audio-frames', 'POST', { cookie: u.cookie, qs: '?id=v1', body: { frames: [{ t: 5, data: JPEG, thumb: JPEG }, { t: 15, data: JPEG, thumb: 'not-a-jpeg!!' }] } });
    assert.equal(r.status, 200); assert.equal(r.body.visual, true);
    const d = (await api(env, 'audio', 'GET', { cookie: u.cookie, qs: '?id=v1' })).body.transcript.visual;
    assert.equal(d.framesAnalysed, 2); assert.equal(d.worst, 'Low'); assert.equal(d.frames[0].thumb, JPEG); assert.equal(d.frames[1].thumb, '', 'a bad preview is dropped, the analysis stands');
});

test('the clip screen shows the visual analysis and the PDF export passes it on', () => {
    const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    for (const s of ['visualCardHtml(t.visual)', 'Visual analysis', 'Risk profile', 'visual: c.t.visual || null']) assert.ok(app.includes(s), s);
});
