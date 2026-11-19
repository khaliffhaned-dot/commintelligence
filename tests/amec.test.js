import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, tokenFromLink, load, site } from './helpers.js';

const NOW = Math.floor(Date.now() / 1000);
let seq = 0;
const item = (env, title, sentiment, { at = NOW - 3600, sector = 'Banking & Finance', audience = 'Business & Industry' } = {}) => {
    const id = 'it' + ++seq;
    env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment,sector,audience) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(id, title, 'https://news.my/' + id, 'The Edge', at, NOW, 'f', 1, sentiment, sector, audience);
    return id;
};
const makeClient = async (env, cookie, name, watchlist) => {
    const c = await api(env, 'clients', 'POST', { cookie, body: site(name) });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    if (watchlist) assert.equal((await api(env, 'clients', 'PATCH', { cookie, qs: '?id=' + c.body.id, body: { watchlist } })).status, 200);
    return c.body.id;
};
const newMember = async (env, ownerCookie, email) => {
    const inv = await api(env, 'team', 'POST', { cookie: ownerCookie, body: { email } });
    return api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(inv.body.link, 'invite'), name: 'Mia', password: 'member-password-1' } });
};
const objective = (over = {}) => ({ name: 'Obj', metric: 'volume', comparator: 'atleast', target: 1, days: 30, ...over });

test('wilson interval: honest about small samples and always within 0-100', async () => {
    const { wilson } = await load('functions/_lib/tags.js');
    assert.deepEqual(wilson(0, 0), { rate: null, low: null, high: null });
    const a = wilson(8, 10);
    assert.equal(a.rate, 80);
    assert.ok(a.low > 48 && a.low < 50 && a.high > 93 && a.high < 95, `got ${a.low}-${a.high}`);
    const big = wilson(800, 1000);
    assert.ok(big.high - big.low < a.high - a.low, 'more reviews give a narrower range');
    const all = wilson(10, 10), none = wilson(0, 10);
    assert.equal(all.high, 100); assert.ok(all.low > 70 && all.low < 73);
    assert.equal(none.low, 0); assert.ok(none.high > 27 && none.high < 29);
});

test('tag reviews: validation, the AI value comes from the database, upsert, delete and summary', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const a = item(env, 'Maybank story', 'Positive'), b = item(env, 'Another story', 'Negative');
    env.sql.prepare('INSERT INTO social_posts (id,channel,text,url,label,published_at,fetched_at,score,sentiment,classified) VALUES (?,?,?,?,?,?,?,?,?,1)').run('sp1', 'reddit', 'post', 'https://r/x', 'r/my', NOW, NOW, 1, 'Neutral');
    const post = (body) => api(env, 'tag-reviews', 'POST', { cookie: u.cookie, body });

    assert.equal((await api(env, 'tag-reviews', 'GET')).status, 401);
    assert.equal((await post({ kind: 'blog', itemId: a, field: 'sentiment', value: 'Positive' })).status, 400);
    assert.equal((await post({ kind: 'news', itemId: a, field: 'party', value: 'PH' })).status, 400);
    assert.equal((await post({ kind: 'news', itemId: a, field: 'sentiment', value: 'Delighted' })).status, 400);
    assert.equal((await post({ kind: 'news', itemId: a, field: 'sector', value: 'Positive' })).status, 400, 'value must belong to the field');
    assert.equal((await post({ kind: 'news', itemId: '', field: 'sentiment', value: 'Positive' })).status, 400);
    assert.equal((await post({ kind: 'news', itemId: 'nope', field: 'sentiment', value: 'Positive' })).status, 404);
    assert.equal((await post({ kind: 'social', itemId: a, field: 'sentiment', value: 'Positive' })).status, 404, 'a news id is not a social id');

    const agree = await post({ kind: 'news', itemId: a, field: 'sentiment', value: 'Positive', ai: 'Negative', agreed: false });
    assert.equal(agree.body.agreed, true, 'agreement is judged against the stored AI tag, not anything the browser claims');
    const wrong = await post({ kind: 'news', itemId: b, field: 'sentiment', value: 'Positive' });
    assert.equal(wrong.body.agreed, false);
    await post({ kind: 'social', itemId: 'sp1', field: 'sentiment', value: 'Neutral' });
    await post({ kind: 'news', itemId: a, field: 'sector', value: 'Healthcare' });

    let sum = (await api(env, 'tag-reviews', 'GET', { cookie: u.cookie })).body.summary;
    assert.deepEqual([sum.sentiment.reviewed, sum.sentiment.agreed, sum.sentiment.corrected, sum.sentiment.rate], [3, 2, 1, 66.7]);
    assert.deepEqual([sum.sector.reviewed, sum.sector.agreed], [1, 0]);
    assert.equal(sum.audience.reviewed, 0);
    assert.equal(sum.audience.rate, null);

    // reviewing the same item again replaces the review rather than adding another
    await post({ kind: 'news', itemId: b, field: 'sentiment', value: 'Negative' });
    sum = (await api(env, 'tag-reviews', 'GET', { cookie: u.cookie })).body.summary;
    assert.deepEqual([sum.sentiment.reviewed, sum.sentiment.agreed], [3, 3]);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM tag_reviews').get().n, 4);

    assert.equal((await api(env, 'tag-reviews', 'DELETE', { cookie: u.cookie, qs: `?kind=news&itemId=${b}&field=sentiment` })).status, 200);
    assert.equal((await api(env, 'tag-reviews', 'DELETE', { cookie: u.cookie, qs: `?kind=news&itemId=${b}&field=sentiment` })).status, 404);
    assert.equal((await api(env, 'tag-reviews', 'DELETE', { cookie: u.cookie, qs: '?kind=news&field=sentiment' })).status, 400);

    const other = await signUp(env);
    assert.equal((await api(env, 'tag-reviews', 'GET', { cookie: other.cookie })).body.summary.sentiment.reviewed, 0, 'another organisation sees none of it');
});

test('reviewed tags correct the reviewing organisation\'s client numbers and nobody else\'s', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const wl = { include: ['Maybank'], competitors: [{ name: 'CIMB' }] };
    const clientA = await makeClient(env, a.cookie, 'Maybank', wl);
    const clientB = await makeClient(env, b.cookie, 'Maybank B', wl);
    const wrong = item(env, 'Maybank fined by regulator', 'Positive'); // the AI got this one wrong
    item(env, 'Maybank posts record profit', 'Positive');
    item(env, 'Maybank faces complaints', 'Negative');

    const cov = async (cookie, id) => (await api(env, 'client-coverage', 'GET', { cookie, qs: '?clientId=' + id })).body.coverage;
    assert.equal((await cov(a.cookie, clientA)).netSentiment, 33, 'before: 2 positive, 1 negative');
    await api(env, 'tag-reviews', 'POST', { cookie: a.cookie, body: { kind: 'news', itemId: wrong, field: 'sentiment', value: 'Negative' } });

    const after = await cov(a.cookie, clientA);
    assert.equal(after.netSentiment, -33, 'after: 1 positive, 2 negative');
    assert.equal(after.reviewed, 1);
    const fixed = after.latest.find((m) => m.id === wrong);
    assert.deepEqual([fixed.sentiment, fixed.aiSentiment, fixed.reviewed], ['Negative', 'Positive', true], 'shows the correction and what the AI said');
    assert.equal((await cov(b.cookie, clientB)).netSentiment, 33, 'another organisation still sees the AI tag');

    // an objective measured on the client uses the corrected tag too
    const obj = await api(env, 'objectives', 'POST', { cookie: a.cookie, body: objective({ metric: 'net_sentiment', target: 0, clientId: clientA }) });
    assert.equal(obj.status, 200);
    const listed = (await api(env, 'objectives', 'GET', { cookie: a.cookie, qs: '?clientId=' + clientA })).body.objectives[0];
    assert.equal(listed.value, -33.3);
    assert.equal(listed.client_name, 'Maybank');
    assert.equal(listed.status, 'Behind');

    // reviewed sector/audience also feed the filters
    await api(env, 'tag-reviews', 'POST', { cookie: a.cookie, body: { kind: 'news', itemId: wrong, field: 'audience', value: 'Consumers & Public' } });
    const byAud = (await cov(a.cookie, clientA)).byAudience;
    assert.ok(byAud.some((x) => x.audience === 'Consumers & Public' && x.articles === 1));
});

test('client objectives: created for a client with a watchlist, measured on its own mentions', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const noWl = await makeClient(env, a.cookie, 'No Watchlist');
    const client = await makeClient(env, a.cookie, 'Maybank', { include: ['Maybank'], exclude: ['Maybank Foundation'], competitors: [{ name: 'CIMB' }] });
    const solo = await makeClient(env, a.cookie, 'Solo Brand', { include: ['Solo Brand'] });
    const bClient = await makeClient(env, b.cookie, 'Maybank B', { include: ['Maybank'] });
    for (let i = 0; i < 3; i++) item(env, 'Maybank positive story ' + i, 'Positive');
    item(env, 'Maybank negative story', 'Negative');
    item(env, 'Maybank neutral story', 'Neutral', { sector: 'Healthcare', audience: 'Consumers & Public' });
    item(env, 'Maybank Foundation gives scholarships', 'Positive');   // excluded
    item(env, 'Maybank old story', 'Positive', { at: NOW - 60 * 86400 }); // outside the window
    item(env, 'CIMB launches a card', 'Positive'); item(env, 'CIMB profit rises', 'Positive');
    item(env, 'Solo Brand opens', 'Positive');
    item(env, 'Unrelated palm oil story', 'Negative');

    const post = (cookie, body) => api(env, 'objectives', 'POST', { cookie, body });
    assert.equal((await post(a.cookie, objective({ clientId: noWl }))).status, 400, 'the client needs a watchlist first');
    assert.match((await post(a.cookie, objective({ clientId: noWl }))).body.error, /watchlist/i);
    assert.equal((await post(a.cookie, objective({ clientId: 'nope' }))).status, 400);
    assert.equal((await post(a.cookie, objective({ clientId: bClient }))).status, 400, 'another organisation\'s client is not usable');
    assert.equal((await post(b.cookie, objective({ clientId: client }))).status, 400);

    const mk = async (over) => { const r = await post(a.cookie, objective({ clientId: client, ...over })); assert.equal(r.status, 200, JSON.stringify(r.body)); };
    await mk({ name: 'Volume', metric: 'volume', target: 5 });
    await mk({ name: 'Positive share', metric: 'positive_share', comparator: 'atleast', target: 50 });
    await mk({ name: 'Negative share', metric: 'negative_share', comparator: 'atmost', target: 10 });
    await mk({ name: 'Net', metric: 'net_sentiment', target: 40 });
    await mk({ name: 'SOV', metric: 'share_of_voice', target: 50 });
    await mk({ name: 'Healthcare only', metric: 'volume', target: 1, sector: 'Healthcare' });
    await mk({ name: 'Consumers net', metric: 'net_sentiment', target: 0, audience: 'Consumers & Public' });
    await post(a.cookie, objective({ name: 'Solo SOV', metric: 'share_of_voice', target: 10, clientId: solo }));
    await post(a.cookie, objective({ name: 'Org wide volume', metric: 'volume', target: 1 }));

    const byName = Object.fromEntries((await api(env, 'objectives', 'GET', { cookie: a.cookie, qs: '?clientId=' + client })).body.objectives.map((o) => [o.name, o]));
    assert.equal(byName.Volume.value, 5, '5 mentions in the window (foundation story excluded, old story outside)');
    assert.equal(byName.Volume.status, 'Met');
    assert.equal(byName['Positive share'].value, 60, '3 of 5 tagged mentions are positive');
    assert.equal(byName['Negative share'].value, 20);
    assert.equal(byName.Net.value, 40);
    assert.equal(byName.SOV.value, 71.4, '5 of (5 + 2 competitor mentions)');
    assert.equal(byName['Healthcare only'].value, 1, 'sector filter applies to the client\'s mentions');
    assert.equal(byName['Consumers net'].value, 0, 'audience filter applies');
    assert.equal(byName.Net.sampleSize, 5);

    const solos = (await api(env, 'objectives', 'GET', { cookie: a.cookie, qs: '?clientId=' + solo })).body.objectives[0];
    assert.equal(solos.value, null, 'no competitors named, so no share of voice');
    assert.equal(solos.status, 'No data');
    assert.match(solos.note, /competitors/i);

    // scopes stay separate
    const all = (await api(env, 'objectives', 'GET', { cookie: a.cookie })).body.objectives;
    assert.equal(all.length, 9);
    const orgReport = (await api(env, 'report', 'GET', { cookie: a.cookie })).body;
    assert.deepEqual(orgReport.impact.objectives.map((o) => o.name), ['Org wide volume'], 'the organisation report lists only organisation-level objectives');
    const clientReport = (await api(env, 'report', 'GET', { cookie: a.cookie, qs: '?clientId=' + client })).body;
    assert.equal(clientReport.impact.total, 7);
    assert.ok(clientReport.impact.objectives.every((o) => o.client_id === client));
    const org = byName.Volume;
    assert.equal((await api(env, 'objectives', 'DELETE', { cookie: b.cookie, qs: '?id=' + org.id })).status, 404, 'cannot delete another organisation\'s objective');
});

test('indicators: validation, targets, values, history, status and stale flag', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const client = await makeClient(env, a.cookie, 'Maybank', { include: ['Maybank'] });
    const bClient = await makeClient(env, b.cookie, 'Other', { include: ['Other'] });
    const post = (cookie, body) => api(env, 'indicators', 'POST', { cookie, body });
    const val = (cookie, body) => api(env, 'indicator-values', 'POST', { cookie, body });
    const ymd = (daysAgo) => new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10);

    for (const bad of [{}, { stage: 'impact' }, { name: 'X', stage: 'results' }, { name: 'X', stage: 'impact', target: 5 }, { name: 'X', stage: 'impact', comparator: 'atleast' },
        { name: 'X', stage: 'impact', comparator: 'about', target: 5 }, { name: 'X', stage: 'impact', comparator: 'atleast', target: 'lots' }, { name: 'X', stage: 'impact', clientId: bClient }, { name: 'X', stage: 'impact', clientId: 'nope' }]) {
        assert.equal((await post(a.cookie, bad)).status, 400, JSON.stringify(bad));
    }
    const leads = await post(a.cookie, { name: 'Qualified leads', stage: 'outcome', unit: 'leads', comparator: 'atleast', target: 100, clientId: client });
    assert.equal(leads.status, 200);
    assert.equal((await post(a.cookie, { name: 'qualified LEADS', stage: 'outcome', clientId: client })).status, 409, 'same name at the same stage is a duplicate');
    assert.equal((await post(a.cookie, { name: 'Qualified leads', stage: 'impact', clientId: client })).status, 200, 'the same name at another stage is fine');
    const orgLevel = await post(a.cookie, { name: 'Brand trust score', stage: 'impact', unit: '/100' });
    assert.equal(orgLevel.status, 200);
    const budget = await post(a.cookie, { name: 'Campaign budget', stage: 'input', unit: 'RM', clientId: client });

    // values
    for (const bad of [{ value: 5, date: ymd(0) }, { indicatorId: leads.body.id, value: 'many', date: ymd(0) }, { indicatorId: leads.body.id, value: '', date: ymd(0) }, { indicatorId: leads.body.id, value: 5 },
        { indicatorId: leads.body.id, value: 5, date: '2026-13-40' }, { indicatorId: leads.body.id, value: 5, date: '18/11/2026' }, { indicatorId: leads.body.id, value: 5, date: ymd(-10) }, { indicatorId: leads.body.id, value: 1e15, date: ymd(0) }, { indicatorId: leads.body.id, value: 5, date: '1999-01-01' }]) {
        assert.equal((await val(a.cookie, bad)).status === 404 || (await val(a.cookie, bad)).status === 400, true, JSON.stringify(bad));
    }
    assert.equal((await val(b.cookie, { indicatorId: leads.body.id, value: 5, date: ymd(0) })).status, 404, 'another organisation cannot add values');
    assert.equal((await val(a.cookie, { indicatorId: leads.body.id, value: 40, date: ymd(60), note: 'CRM export' })).status, 200);
    assert.equal((await val(a.cookie, { indicatorId: leads.body.id, value: 80, date: ymd(30), note: 'x'.repeat(500) })).status, 200);
    const replaced = await val(a.cookie, { indicatorId: leads.body.id, value: 85, date: ymd(30), note: 'corrected' });
    assert.equal(replaced.body.replaced, true, 'one value per date');
    assert.equal((await val(a.cookie, { indicatorId: budget.body.id, value: 25000, date: ymd(100) })).status, 200);

    const list = (await api(env, 'indicators', 'GET', { cookie: a.cookie, qs: '?clientId=' + client })).body.indicators;
    assert.equal(list.length, 3, 'only this client\'s indicators');
    const l = list.find((x) => x.name === 'Qualified leads' && x.stage === 'outcome');
    assert.equal(l.latest.value, 85);
    assert.equal(l.latest.note, 'corrected');
    assert.equal(l.previous.value, 40);
    assert.equal(l.change, 45);
    assert.deepEqual(l.history.map((h) => h.value), [40, 85], 'oldest first for charting');
    assert.equal(l.status, 'On track', '85 against at least 100: within 30%');
    assert.equal(l.stale, false);
    const stale = list.find((x) => x.name === 'Campaign budget');
    assert.equal(stale.stale, false, '100 days old is within the 120-day limit');
    await val(a.cookie, { indicatorId: budget.body.id, value: 26000, date: '2025-01-15' });
    assert.equal((await api(env, 'indicators', 'GET', { cookie: a.cookie, qs: '?clientId=' + client })).body.indicators.find((x) => x.name === 'Campaign budget').stale, false, 'the latest value (100 days ago) still counts');
    const orgList = (await api(env, 'indicators', 'GET', { cookie: a.cookie })).body.indicators;
    assert.deepEqual(orgList.map((x) => x.name), ['Brand trust score'], 'no clientId means organisation-level only');
    assert.equal((await api(env, 'indicators', 'GET', { cookie: a.cookie, qs: '?clientId=' + bClient })).status, 404);

    // edit, targets
    assert.equal((await api(env, 'indicators', 'PATCH', { cookie: a.cookie, qs: '?id=' + leads.body.id, body: { target: 70 } })).status, 200);
    assert.equal((await api(env, 'indicators', 'GET', { cookie: a.cookie, qs: '?clientId=' + client })).body.indicators.find((x) => x.id === leads.body.id).status, 'Met');
    assert.equal((await api(env, 'indicators', 'PATCH', { cookie: a.cookie, qs: '?id=' + leads.body.id, body: { comparator: 'sideways' } })).status, 400);
    assert.equal((await api(env, 'indicators', 'PATCH', { cookie: b.cookie, qs: '?id=' + leads.body.id, body: { name: 'Hijack' } })).status, 404);
    assert.equal((await api(env, 'indicators', 'PATCH', { cookie: a.cookie, qs: '?id=' + leads.body.id, body: { name: '  ' } })).status, 400);

    // stale: a value older than 120 days
    const old = await post(a.cookie, { name: 'Old survey', stage: 'outtake', clientId: client });
    await val(a.cookie, { indicatorId: old.body.id, value: 61, date: ymd(200) });
    assert.equal((await api(env, 'indicators', 'GET', { cookie: a.cookie, qs: '?clientId=' + client })).body.indicators.find((x) => x.name === 'Old survey').stale, true);
});

test('indicators: removing values and indicators, who may, and cascade when a client is deleted', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Agency A' });
    const mia = await newMember(env, owner.cookie, 'mia@example.com');
    const client = await makeClient(env, owner.cookie, 'Maybank', { include: ['Maybank'] });
    const ind = await api(env, 'indicators', 'POST', { cookie: owner.cookie, body: { name: 'Leads', stage: 'outcome', clientId: client } });
    const ownerVal = await api(env, 'indicator-values', 'POST', { cookie: owner.cookie, body: { indicatorId: ind.body.id, value: 10, date: '2026-10-01' } });
    const miaVal = await api(env, 'indicator-values', 'POST', { cookie: mia.cookie, body: { indicatorId: ind.body.id, value: 20, date: '2026-10-02' } });
    assert.equal(miaVal.status, 200, 'members can enter values');

    assert.equal((await api(env, 'indicator-values', 'DELETE', { cookie: mia.cookie, qs: '?id=' + ownerVal.body.id })).status, 403, 'a member cannot remove someone else\'s value');
    assert.equal((await api(env, 'indicator-values', 'DELETE', { cookie: mia.cookie, qs: '?id=' + miaVal.body.id })).status, 200, 'but can remove their own');
    assert.equal((await api(env, 'indicator-values', 'DELETE', { cookie: mia.cookie, qs: '?id=' + miaVal.body.id })).status, 404);
    assert.equal((await api(env, 'indicators', 'DELETE', { cookie: mia.cookie, qs: '?id=' + ind.body.id })).status, 403, 'only owners delete indicators');

    // a client's objectives, indicators and values go when the client does; pitches stay but are detached
    await api(env, 'objectives', 'POST', { cookie: owner.cookie, body: objective({ clientId: client }) });
    const pitch = await api(env, 'pitches', 'POST', { cookie: owner.cookie, body: { subject: 'Hello', clientId: client, status: 'Sent' } });
    assert.equal(pitch.status, 200);
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: owner.cookie, qs: '?id=' + client })).status, 200, 'archived first');
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: owner.cookie, qs: '?id=' + client + '&permanent=1' })).status, 200, 'then permanently deleted');
    const count = (t) => env.sql.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    assert.deepEqual([count('objectives'), count('indicators'), count('indicator_values')], [0, 0, 0]);
    assert.equal(env.sql.prepare('SELECT client_id FROM pitches').get().client_id, null);
    assert.equal(count('pitches'), 1);
});

test('indicators: limits per organisation', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    for (let i = 0; i < 40; i++) assert.equal((await api(env, 'indicators', 'POST', { cookie: u.cookie, body: { name: 'Indicator ' + i, stage: 'impact' } })).status, 200);
    assert.equal((await api(env, 'indicators', 'POST', { cookie: u.cookie, body: { name: 'One too many', stage: 'impact' } })).status, 400);
});

test('report: the evaluation chain, scoped to a client, with measured and entered items kept apart', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const client = await makeClient(env, a.cookie, 'Maybank', { include: ['Maybank'], competitors: [{ name: 'CIMB' }] });
    const other = await makeClient(env, a.cookie, 'Other', { include: ['Other Brand'] });
    for (let i = 0; i < 4; i++) item(env, 'Maybank story ' + i, i < 3 ? 'Positive' : 'Negative');
    item(env, 'CIMB story', 'Positive');
    item(env, 'Other Brand story', 'Positive');

    assert.equal((await api(env, 'pitches', 'POST', { cookie: a.cookie, body: { subject: 'x', clientId: 'nope' } })).status, 400);
    await api(env, 'pitches', 'POST', { cookie: a.cookie, body: { subject: 'Maybank pitch 1', clientId: client, status: 'Sent' } });
    await api(env, 'pitches', 'POST', { cookie: a.cookie, body: { subject: 'Maybank pitch 2', clientId: client, status: 'Sent' } });
    await api(env, 'pitches', 'POST', { cookie: a.cookie, body: { subject: 'Other pitch', clientId: other, status: 'Sent' } });
    await api(env, 'pitches', 'POST', { cookie: a.cookie, body: { subject: 'Unassigned', status: 'Sent' } });
    await api(env, 'objectives', 'POST', { cookie: a.cookie, body: objective({ name: 'Net sentiment', metric: 'net_sentiment', target: 20, clientId: client }) });
    const lead = await api(env, 'indicators', 'POST', { cookie: a.cookie, body: { name: 'Leads', stage: 'outcome', unit: 'leads', comparator: 'atleast', target: 50, clientId: client } });
    await api(env, 'indicator-values', 'POST', { cookie: a.cookie, body: { indicatorId: lead.body.id, value: 60, date: new Date().toISOString().slice(0, 10), note: 'CRM' } });
    const budget = await api(env, 'indicators', 'POST', { cookie: a.cookie, body: { name: 'Budget', stage: 'input', unit: 'RM', clientId: client } });
    await api(env, 'indicator-values', 'POST', { cookie: a.cookie, body: { indicatorId: budget.body.id, value: 20000, date: new Date().toISOString().slice(0, 10) } });
    const orgInd = await api(env, 'indicators', 'POST', { cookie: a.cookie, body: { name: 'Org trust score', stage: 'impact' } });
    await api(env, 'indicator-values', 'POST', { cookie: a.cookie, body: { indicatorId: orgInd.body.id, value: 71, date: new Date().toISOString().slice(0, 10) } });

    const r = (await api(env, 'report', 'GET', { cookie: a.cookie, qs: '?clientId=' + client })).body;
    assert.deepEqual(r.chain.map((s) => s.key), ['objectives', 'inputs', 'activities', 'outputs', 'outtakes', 'outcomes', 'impact'], 'the AMEC order');
    const stage = (k) => r.chain.find((s) => s.key === k).items;
    const byLabel = (k, label) => stage(k).find((i) => i.label === label);

    assert.equal(stage('objectives')[0].label, 'Net sentiment');
    assert.equal(stage('objectives')[0].value, 50, '3 positive, 1 negative of 4');
    assert.equal(byLabel('inputs', 'Budget').value, 20000);
    assert.equal(byLabel('inputs', 'Budget').source, 'entered');
    assert.equal(byLabel('activities', 'Pitches sent').value, 2, 'only this client\'s pitches');
    assert.equal(byLabel('activities', 'Pitches sent').source, 'measured');
    assert.equal(byLabel('outputs', 'Mentions').value, 4);
    assert.equal(byLabel('outputs', 'Share of voice').value, 80, '4 of (4 + 1 competitor mention)');
    assert.equal(byLabel('outtakes', 'Net sentiment').value, 50);
    assert.equal(byLabel('outtakes', 'Positive share').value, 75);
    assert.equal(byLabel('outcomes', 'Leads').value, 60);
    assert.equal(byLabel('outcomes', 'Leads').status, 'Met');
    assert.equal(byLabel('outcomes', 'Leads').note, 'CRM');
    assert.equal(r.chain.find((s) => s.key === 'impact').items.length, 0, 'organisation-level indicators do not appear in a client\'s chain');
    assert.ok(r.chain.flatMap((s) => s.items).every((i) => i.source === 'measured' || i.source === 'entered'), 'every item says where it came from');
    assert.equal(r.scope.name, 'Maybank');
    assert.equal(r.outreach.sent, 2);

    const org = (await api(env, 'report', 'GET', { cookie: a.cookie })).body;
    assert.equal(org.scope.type, 'organisation');
    assert.equal(org.chain.find((s) => s.key === 'impact').items[0].label, 'Org trust score');
    assert.equal(org.chain.find((s) => s.key === 'outcomes').items.length, 0, 'client indicators do not appear in the organisation chain');
    assert.equal(org.outreach.sent, 4);

    // a client with no watchlist yet, and an unknown client
    const bare = await makeClient(env, a.cookie, 'Bare');
    const needs = (await api(env, 'report', 'GET', { cookie: a.cookie, qs: '?clientId=' + bare })).body;
    assert.equal(needs.needsWatchlist, true);
    assert.deepEqual(needs.chain.map((s) => s.key).length, 7);
    assert.equal((await api(env, 'report', 'GET', { cookie: a.cookie, qs: '?clientId=nope' })).status, 404);
    const b = await signUp(env, { orgName: 'Agency B' });
    assert.equal((await api(env, 'report', 'GET', { cookie: b.cookie, qs: '?clientId=' + client })).status, 404, 'another organisation cannot read this client\'s report');
});

test('chain: indicators without a target have no status; entered items carry their date and note', async () => {
    const { buildChain, indicatorStatus } = await load('functions/_lib/indicators.js');
    assert.equal(indicatorStatus({ comparator: null, target: null }, 5), null);
    assert.equal(indicatorStatus({ comparator: 'atmost', target: 100 }, 90), 'Met');
    assert.equal(indicatorStatus({ comparator: 'atmost', target: 100 }, 120), 'On track');
    assert.equal(indicatorStatus({ comparator: 'atmost', target: 100 }, 200), 'Behind');
    assert.equal(indicatorStatus({ comparator: 'atleast', target: 2 }, 1.8), 'On track', 'slack scales with the target, so small numbers are judged fairly');
    assert.equal(indicatorStatus({ comparator: 'atleast', target: 2 }, 1), 'Behind');
    const chain = buildChain({ objectives: [], indicators: [{ id: 'i', stage: 'outcome', name: 'Visits', unit: '', latest: { value: 5, onDate: '2026-11-01', note: 'GA' }, change: 1, target: null, comparator: null, status: null, stale: false }], derived: { activities: [], outputs: [], outtakes: [] } });
    const v = chain.find((s) => s.key === 'outcomes').items[0];
    assert.deepEqual([v.source, v.asOf, v.note, v.status], ['entered', '2026-11-01', 'GA', null]);
});
