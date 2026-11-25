import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, load } from './helpers.js';

function fakeR2() {
    const store = new Map();
    return { store, put: async (k, v) => { store.set(k, v); }, get: async (k) => (store.has(k) ? { body: store.get(k) } : null), list: async ({ prefix }) => ({ objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, uploaded: new Date(), size: 1 })), truncated: false }) };
}
const SNAP = (org) => JSON.stringify({ savedAt: '2026-11-20T02:00:00.000Z', organisation: org, report: { days: 30, scope: { type: 'organisation' }, outputs: { articles: 412, sources: 37, bySource: [{ source: 'The Star', n: 40 }] }, outcomes: { sentimentMix: { Positive: 120, Neutral: 250, Negative: 42 }, netSentiment: 19 }, impact: { objectives: [{ name: 'Share of voice <30%>', status: 'Met' }], met: 1, total: 1 }, outreach: { sent: 12, coverageRate: 25 } } });
const open = async (env, url) => {
    const mod = await load('functions/r/[token].js');
    const token = url.split('/r/')[1];
    const res = await mod.onRequestGet({ request: new Request(url), env, params: { token } });
    return { status: res.status, html: await res.text(), headers: res.headers };
};

test('report links: only an approved saved report can be shared; the client sees that frozen copy until the link is revoked', async () => {
    const REPORTS = fakeR2();
    const env = makeEnv({ extra: { REPORTS } });
    const owner = await signUp(env, { orgName: 'Alpha' });
    const key = `${owner.org.id}/2026-11-20T02-00-00-000Z.json`;
    await REPORTS.put(key, SNAP('Alpha'));
    assert.equal((await api(env, 'report-shares', 'POST', { cookie: owner.cookie, body: { key } })).status, 409, 'not approved yet');
    assert.equal((await api(env, 'snapshots', 'PATCH', { cookie: owner.cookie, qs: '?key=' + encodeURIComponent(key) })).status, 200);
    const made = await api(env, 'report-shares', 'POST', { cookie: owner.cookie, body: { key, title: 'November report', days: 14 } });
    assert.equal(made.status, 200);
    assert.match(made.body.url, /\/r\/[A-Za-z0-9_-]{20,}$/);

    const page = await open(env, made.body.url);
    assert.equal(page.status, 200);
    assert.match(page.html, /<h1>November report<\/h1>/);
    assert.match(page.html, /412/);
    assert.match(page.html, /Share of voice &lt;30%&gt;/, 'text is escaped');
    assert.match(page.html, /matches the fingerprint/);
    assert.match(page.headers.get('X-Robots-Tag'), /noindex/);
    assert.equal((await api(env, 'report-shares', 'GET', { cookie: owner.cookie })).body.shares[0].views, 1);

    await REPORTS.put(key, SNAP('Alpha (edited)'));
    assert.match((await open(env, made.body.url)).html, /no longer matches/, 'a changed file is called out');

    assert.equal((await api(env, 'report-shares', 'DELETE', { cookie: owner.cookie, qs: '?id=' + made.body.id })).status, 200);
    assert.equal((await open(env, made.body.url)).status, 404);
    assert.equal((await open(env, 'https://app.example.com/r/not-a-real-token-at-all-xx')).status, 404);
});

test('report links: owners only, own reports only, and an expired link stops working', async () => {
    const REPORTS = fakeR2();
    const env = makeEnv({ extra: { REPORTS } });
    const a = await signUp(env, { orgName: 'Alpha' }), b = await signUp(env, { orgName: 'Beta' });
    const key = `${a.org.id}/2026-11-20T02-00-00-000Z.json`;
    await REPORTS.put(key, SNAP('Alpha'));
    await api(env, 'snapshots', 'PATCH', { cookie: a.cookie, qs: '?key=' + encodeURIComponent(key) });
    assert.equal((await api(env, 'report-shares', 'POST', { cookie: b.cookie, body: { key } })).status, 404, 'another organisation cannot share it');
    const made = await api(env, 'report-shares', 'POST', { cookie: a.cookie, body: { key } });
    assert.equal((await api(env, 'report-shares', 'GET', { cookie: b.cookie })).body.shares.length, 0);
    assert.equal((await api(env, 'report-shares', 'DELETE', { cookie: b.cookie, qs: '?id=' + made.body.id })).status, 404);
    env.sql.prepare('UPDATE report_shares SET expires_at = 1 WHERE id = ?').run(made.body.id);
    const page = await open(env, made.body.url);
    assert.equal(page.status, 404);
    assert.match(page.html, /expired/);
});

test('contacts: provenance is kept, a source link must be a web address, verify stamps today, and do-not-contact blocks new pitches', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' });
    assert.equal((await api(env, 'contacts', 'POST', { cookie: owner.cookie, body: { name: 'Aina', sourceUrl: 'javascript:alert(1)' } })).status, 400);
    const c = await api(env, 'contacts', 'POST', { cookie: owner.cookie, body: { name: 'Aina', outlet: 'Malaysiakini', sourceNote: 'Byline, 12 Nov', sourceUrl: 'https://www.malaysiakini.com/news/1', languages: 'BM, EN', location: 'KL' } });
    assert.equal(c.status, 200);
    let row = (await api(env, 'contacts', 'GET', { cookie: owner.cookie })).body.contacts[0];
    assert.equal(row.sourceNote, 'Byline, 12 Nov');
    assert.equal(row.verifiedAt, null);
    const v = await api(env, 'contacts', 'PATCH', { cookie: owner.cookie, qs: '?id=' + c.body.id, body: { verify: true } });
    assert.ok(v.body.verifiedAt);
    row = (await api(env, 'contacts', 'GET', { cookie: owner.cookie })).body.contacts[0];
    assert.equal(row.verifiedByName, 'Test User');
    assert.equal(row.sourceUrl, 'https://www.malaysiakini.com/news/1', 'unchanged fields are kept');
    await api(env, 'contacts', 'PATCH', { cookie: owner.cookie, qs: '?id=' + c.body.id, body: { doNotContact: true } });
    assert.equal((await api(env, 'pitches', 'POST', { cookie: owner.cookie, body: { subject: 'Launch', contactId: c.body.id } })).status, 409);
});
