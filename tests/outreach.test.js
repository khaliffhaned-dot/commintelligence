import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

test('contacts and pitches: validation, linking coverage, organisation isolation', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Org A' });
    const b = await signUp(env, { orgName: 'Org B' });
    env.sql.exec("INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment,sector,audience) VALUES ('i1','SME financing grows','https://news.my/a1','The Edge',strftime('%s','now'),strftime('%s','now'),'f',1,'Positive','Banking & Finance','Business & Industry')");

    const c = await api(env, 'contacts', 'POST', { cookie: a.cookie, body: { name: 'Aisha', outlet: 'The Edge', email: 'Aisha@Edge.my' } });
    assert.equal(c.status, 200);
    assert.equal((await api(env, 'contacts', 'POST', { cookie: a.cookie, body: { name: 'Dup', email: 'aisha@edge.my' } })).status, 409);
    assert.equal((await api(env, 'contacts', 'POST', { cookie: a.cookie, body: { name: 'Bad', email: 'nope' } })).status, 400);

    const p = await api(env, 'pitches', 'POST', { cookie: a.cookie, body: { subject: 'SME report', contactId: c.body.id, status: 'Sent', followupDate: '2020-01-01' } });
    assert.equal(p.status, 200);
    assert.equal((await api(env, 'pitches', 'POST', { cookie: b.cookie, body: { subject: 'x', contactId: c.body.id } })).status, 400, 'another org cannot use my contact');
    assert.equal((await api(env, 'pitches', 'POST', { cookie: a.cookie, body: { subject: 'x', status: 'Covered' } })).status, 400);

    const list = await api(env, 'pitches', 'GET', { cookie: a.cookie });
    assert.equal(list.body.summary.sent, 1);
    assert.equal(list.body.summary.followupsDue, 1);

    assert.equal((await api(env, 'pitches', 'PATCH', { cookie: b.cookie, qs: '?id=' + p.body.id, body: { status: 'Replied' } })).status, 404);
    assert.equal((await api(env, 'pitches', 'PATCH', { cookie: a.cookie, qs: '?id=' + p.body.id, body: { status: 'Covered' } })).status, 400, 'Covered needs an article link');
    assert.equal((await api(env, 'pitches', 'PATCH', { cookie: a.cookie, qs: '?id=' + p.body.id, body: { coverageUrl: 'javascript:alert(1)' } })).status, 400);
    const linked = await api(env, 'pitches', 'PATCH', { cookie: a.cookie, qs: '?id=' + p.body.id, body: { coverageUrl: 'https://news.my/a1' } });
    assert.equal(linked.body.linkedToStoredArticle, true);

    const after = (await api(env, 'pitches', 'GET', { cookie: a.cookie })).body;
    assert.equal(after.pitches[0].coverageTitle, 'SME financing grows');
    assert.equal(after.summary.coverageRate, 100);
    assert.equal((await api(env, 'pitches', 'GET', { cookie: b.cookie })).body.pitches.length, 0);
    assert.equal((await api(env, 'report', 'GET', { cookie: a.cookie })).body.outreach.byStatus.Covered, 1);

    assert.equal((await api(env, 'contacts', 'DELETE', { cookie: b.cookie, qs: '?id=' + c.body.id })).status, 404);
    assert.equal((await api(env, 'contacts', 'DELETE', { cookie: a.cookie, qs: '?id=' + c.body.id })).status, 200);
    assert.equal((await api(env, 'pitches', 'GET', { cookie: a.cookie })).body.pitches[0].contactName, null, 'pitch survives contact deletion');
});
