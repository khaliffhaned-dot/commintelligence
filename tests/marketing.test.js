import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, bizSignUp, site } from './helpers.js';
import { competitorBoard, normaliseBrief, writeBrief, briefFacts } from '../functions/_lib/marketing.js';

const NOW = Math.floor(Date.now() / 1000);
const addItem = (env, id, title, source, ageDays, sentiment = 'Positive') =>
    env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, sentiment, classified) VALUES (?,?,?,?,?,?,?,1)').run(id, title, `https://news.test/${id}`, source, NOW - ageDays * 86400, NOW, sentiment);

async function setup() {
    const env = makeEnv({});
    const u = await bizSignUp(env, { orgName: 'Market Agency' });
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    const clientId = c.body.id || c.body.client?.id || env.sql.prepare('SELECT id FROM clients').get().id;
    env.sql.prepare('UPDATE clients SET watchlist = ? WHERE id = ?').run(JSON.stringify({ include: ['Maybank'], exclude: [], competitors: [{ name: 'CIMB', terms: ['CIMB'] }] }), clientId);
    return { env, u, clientId };
}

test('the competitor board counts the client and each rival, with shares that add up', () => {
    const rows = [
        { title: 'Maybank launches app', source: 'The Star', publishedAt: NOW, sentiment: 'Positive', url: 'u1' },
        { title: 'CIMB raises rates', source: 'Bernama', publishedAt: NOW, sentiment: 'Negative', url: 'u2' },
        { title: 'CIMB and Maybank partner', source: 'The Edge', publishedAt: NOW, sentiment: 'Neutral', url: 'u3' },
        { title: 'CIMB opens branch', source: 'Bernama', publishedAt: NOW, sentiment: 'Positive', url: 'u4' },
    ];
    const b = competitorBoard(rows, { include: ['Maybank'], exclude: [], competitors: [{ name: 'CIMB', terms: ['CIMB'] }] });
    assert.equal(b.client.mentions, 2); assert.equal(b.rivals[0].mentions, 3);
    assert.equal(b.client.share + b.rivals[0].share, 100);
    assert.deepEqual(b.outpacing, ['CIMB']); assert.equal(b.rivals[0].topSources[0].source, 'Bernama');
});

test('a model brief is cleaned: unknown channels fall back, empty items are dropped, confidence never exceeds the scale', () => {
    const b = normaliseBrief({ summary: 'x', audiences: [{ name: 'Young savers', why: 'y', channels: ['tiktok', 'myspace'], confidence: 'certain' }, { name: '' }], contentIdeas: [{ title: 'Explainer', channel: 'myspace', basedOn: 'h' }, { title: '' }], hooks: ['a', '', 'b'] });
    assert.deepEqual(b.audiences, [{ name: 'Young savers', why: 'y', channels: ['tiktok'], confidence: 'low' }]);
    assert.deepEqual(b.contentIdeas.map((i) => [i.title, i.channel]), [['Explainer', 'other']]);
    assert.deepEqual(b.hooks, ['a', 'b']);
});

test('the brief is grounded in coverage facts and survives a first model that fails', async () => {
    let n = 0;
    const out = await writeBrief({ env: {}, orgId: 'o', facts: '{}', call: async () => { if (n++ === 0) throw new Error('down'); return { choices: [{ message: { content: JSON.stringify({ audiences: [{ name: 'SME owners' }], contentIdeas: [{ title: 'Rate guide', channel: 'linkedin' }] }) } }] }; } });
    assert.equal(n, 2); assert.equal(out.brief.contentIdeas[0].channel, 'linkedin');
    const f = JSON.parse(briefFacts({ clientName: 'Maybank', industry: null, days: 30, coverage: { mentions: 2, sentiment: {}, netSentiment: 0, topSources: [], byAudience: [], latest: [{ title: 'T', source: 'S', sentiment: 'Positive' }] }, board: { rivals: [] } }));
    assert.equal(f.recentHeadlines[0].title, 'T');
});

test('the content calendar adds, lists by date range, edits, and deletes; bad input is refused', async () => {
    const { env, u, clientId } = await setup();
    const post = await api(env, 'content-plan', 'POST', { cookie: u.cookie, body: { title: 'Raya greeting', plannedOn: '2026-12-20', channel: 'instagram', clientId } });
    assert.equal(post.status, 200);
    assert.equal((await api(env, 'content-plan', 'POST', { cookie: u.cookie, body: { title: 'x', plannedOn: 'soon' } })).status, 400);
    assert.equal((await api(env, 'content-plan', 'POST', { cookie: u.cookie, body: { title: 'x', plannedOn: '2026-12-20', channel: 'myspace' } })).status, 400);
    const list = await api(env, 'content-plan', 'GET', { cookie: u.cookie, qs: '?from=2026-12-01&to=2026-12-31' });
    assert.equal(list.body.items.length, 1); assert.equal(list.body.items[0].channel, 'instagram');
    assert.equal((await api(env, 'content-plan', 'GET', { cookie: u.cookie, qs: '?from=2027-01-01&to=2027-01-31' })).body.items.length, 0);
    assert.equal((await api(env, 'content-plan', 'PATCH', { cookie: u.cookie, qs: `?id=${post.body.id}`, body: { status: 'ready', caption: 'Selamat Hari Raya' } })).status, 200);
    assert.equal((await api(env, 'content-plan', 'GET', { cookie: u.cookie, qs: '?from=2026-12-01&to=2026-12-31' })).body.items[0].status, 'ready');
    assert.equal((await api(env, 'content-plan', 'DELETE', { cookie: u.cookie, qs: `?id=${post.body.id}` })).status, 200);
});

test('another organisation cannot read or change a planned post', async () => {
    const { env, u } = await setup();
    const post = await api(env, 'content-plan', 'POST', { cookie: u.cookie, body: { title: 'Private', plannedOn: '2026-12-20' } });
    const other = await bizSignUp(env, { email: 'other@example.com', orgName: 'Other Agency' });
    assert.equal((await api(env, 'content-plan', 'GET', { cookie: other.cookie, qs: '?from=2026-12-01&to=2026-12-31' })).body.items.length, 0);
    assert.equal((await api(env, 'content-plan', 'PATCH', { cookie: other.cookie, qs: `?id=${post.body.id}`, body: { title: 'Hacked' } })).status, 404);
    assert.equal((await api(env, 'content-plan', 'DELETE', { cookie: other.cookie, qs: `?id=${post.body.id}` })).status, 404);
});

test('competitors endpoint compares from stored coverage', async () => {
    const { env, u, clientId } = await setup();
    addItem(env, 'a', 'Maybank launches app', 'The Star', 2); addItem(env, 'b', 'CIMB raises rates', 'Bernama', 3, 'Negative'); addItem(env, 'c', 'CIMB branch opens', 'Bernama', 4);
    const r = await api(env, 'competitors', 'GET', { cookie: u.cookie, qs: `?clientId=${clientId}&days=30` });
    assert.equal(r.status, 200); assert.equal(r.body.client.mentions, 1); assert.equal(r.body.rivals[0].mentions, 2); assert.equal(r.body.hasRivals, true);
    assert.equal((await api(env, 'competitors', 'GET', { cookie: u.cookie, qs: '?clientId=nope' })).status, 404);
});

test('campaign performance compares the campaign period with the one before and counts the plan', async () => {
    const { env, u, clientId } = await setup();
    const from = new Date((NOW - 10 * 86400) * 1000).toISOString().slice(0, 10);
    const camp = await api(env, 'campaigns', 'POST', { cookie: u.cookie, body: { name: 'Raya push', clientId, startsOn: from, status: 'active' } });
    addItem(env, 'a', 'Maybank Raya campaign', 'The Star', 2); addItem(env, 'b', 'Maybank Raya ad', 'Bernama', 3); addItem(env, 'c', 'Maybank earlier story', 'The Star', 14, 'Negative');
    await api(env, 'content-plan', 'POST', { cookie: u.cookie, body: { title: 'Teaser', plannedOn: from, campaignId: camp.body.id, clientId, status: 'ready' } });
    const r = await api(env, 'campaign-performance', 'GET', { cookie: u.cookie, qs: `?id=${camp.body.id}` });
    assert.equal(r.status, 200); assert.equal(r.body.mentions, 2); assert.equal(r.body.before, 1); assert.equal(r.body.delta.mentions, 100);
    assert.deepEqual(r.body.plan.byStatus, { ready: 1 });
    const nodate = await api(env, 'campaigns', 'POST', { cookie: u.cookie, body: { name: 'No dates', clientId } });
    assert.equal((await api(env, 'campaign-performance', 'GET', { cookie: u.cookie, qs: `?id=${nodate.body.id}` })).status, 409);
});

test('the marketing brief needs coverage to ground it, and a caption needs a title', async () => {
    const { env, u, clientId } = await setup();
    env.AI = { run: async () => ({ response: JSON.stringify({ audiences: [{ name: 'A' }], contentIdeas: [{ title: 'Idea', channel: 'x' }] }) }) };
    const none = await api(env, 'marketing-brief', 'POST', { cookie: u.cookie, body: { clientId, days: 30 } });
    assert.equal(none.status, 422);
    assert.equal((await api(env, 'marketing-brief', 'POST', { cookie: u.cookie, body: { clientId, caption: { title: '' } } })).status, 400);
});
