import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { assess } from '../functions/_lib/cases.js';

test('assessment rules: corroborated or disputed need an independent source, a strength and a written conclusion', () => {
    const ok = { status: 'corroborated', strength: 'moderate', note: 'The outlet confirmed it in writing.', independentSources: 1 };
    assert.equal(assess(ok).ok, true);
    assert.match(assess({ ...ok, independentSources: 0 }).error, /independent source/);
    assert.match(assess({ ...ok, strength: 'unassessed' }).error, /how strong/);
    assert.match(assess({ ...ok, note: 'yes' }).error, /conclusion/);
    assert.equal(assess({ ...ok, status: 'inconclusive', independentSources: 0 }).ok, true, 'a case can always be called inconclusive, with a reason');
    assert.equal(assess({ status: 'in_review', strength: 'unassessed', note: '', independentSources: 0 }).ok, true);
    assert.ok(assess({ ...ok, status: 'nonsense' }).error);
});

test('case files: opened, evidenced, assessed under the rules, and private to their organisation', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' }), other = await signUp(env, { orgName: 'Beta' });
    assert.equal((await api(env, 'cases', 'POST', { cookie: owner.cookie, body: { title: 'x', mediaType: 'image' } })).status, 400, 'title too short');
    assert.equal((await api(env, 'cases', 'POST', { cookie: owner.cookie, body: { title: 'Flood photo', mediaType: 'hologram' } })).status, 400);
    const made = await api(env, 'cases', 'POST', { cookie: owner.cookie, body: { title: 'Flood photo in a news post', mediaType: 'image', sourceUrl: 'https://example.my/post', claimText: 'A road under water in Klang.' } });
    assert.equal(made.status, 200);
    const id = made.body.id;
    const ev = (cookie, b) => api(env, 'evidence', 'POST', { cookie, body: { subjectKind: 'case', subjectId: id, ...b } });
    assert.equal((await ev(other.cookie, { kind: 'metadata', text: 'x' })).status, 404, 'not their case');
    assert.equal((await ev(owner.cookie, { kind: 'independent_source', text: 'Council statement' })).status, 400, 'an independent source needs a link');
    assert.equal((await ev(owner.cookie, { kind: 'metadata', text: 'Photo taken 3 days earlier per EXIF.' })).status, 200);
    const assess1 = (b) => api(env, 'cases', 'PATCH', { cookie: owner.cookie, qs: '?id=' + id, body: b });
    const refused = await assess1({ status: 'disputed', evidenceStrength: 'moderate', conclusionNote: 'The photo predates the flood.' });
    assert.equal(refused.status, 400); assert.equal(refused.body.code, 'assessment_refused');
    assert.equal((await ev(owner.cookie, { kind: 'independent_source', text: 'Council confirms no flooding that day', url: 'https://council.example.my/notice' })).status, 200);
    assert.equal((await assess1({ status: 'disputed', evidenceStrength: 'moderate', conclusionNote: 'The photo predates the flood and the council confirms no flooding.' })).status, 200);
    const d = await api(env, 'cases', 'GET', { cookie: owner.cookie, qs: '?id=' + id });
    assert.equal(d.body.case.status, 'disputed'); assert.equal(d.body.case.independentSources, 1); assert.equal(d.body.entries.length, 2); assert.ok(d.body.case.reviewedAt);
    const list = await api(env, 'cases', 'GET', { cookie: owner.cookie, qs: '?status=disputed' });
    assert.equal(list.body.cases.length, 1);
    assert.equal((await api(env, 'cases', 'GET', { cookie: other.cookie })).body.cases.length, 0);
    assert.equal((await api(env, 'cases', 'GET', { cookie: other.cookie, qs: '?id=' + id })).status, 404);
    assert.equal((await api(env, 'cases', 'PATCH', { cookie: other.cookie, qs: '?id=' + id, body: { status: 'inconclusive', conclusionNote: 'Could not establish it.' } })).status, 404);
    assert.equal((await api(env, 'cases', 'PATCH', { cookie: owner.cookie, qs: '?id=' + id, body: { title: 'Flood photo, renamed' } })).status, 200);
});
