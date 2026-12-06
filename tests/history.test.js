import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, load, site } from './helpers.js';

const realFetch = globalThis.fetch;
const gdelt = (articles) => ({ ok: true, text: async () => JSON.stringify({ articles }) });
const art = (title, seen, domain = 'thestar.com.my') => ({ title, url: `https://${domain}/` + encodeURIComponent(title), seendate: seen, domain, language: 'English' });

async function setup(env, cookie, name = 'Maybank') {
    const c = await api(env, 'clients', 'POST', { cookie, body: site(name) });
    await api(env, 'clients', 'PATCH', { cookie, qs: '?id=' + c.body.id, body: { watchlist: { include: [name], exclude: ['Islamic'] } } });
    return c.body.id;
}

test('quarterWindows: three years back, newest first, ending today', async () => {
    const { quarterWindows } = await load('functions/_lib/gdelt.js');
    const w = quarterWindows(new Date(Date.UTC(2026, 10, 18)), 3);
    assert.equal(w[0].label, 'Q4 2026');
    assert.equal(w[0].to, '20261118235959', 'the current quarter stops at today');
    assert.equal(w.at(-1).label, 'Q4 2023');
    assert.equal(w.at(-1).from, '20231118000000', 'the oldest window starts exactly three years ago');
    assert.equal(w.length, 13);
    assert.deepEqual(w.map((x) => x.index), [...Array(13).keys()]);
    assert.equal(w[1].from, '20260701000000');
    assert.equal(w[1].to, '20260930235959');
});

test('buildQuery: quoted phrases, short terms dropped, Malaysia only', async () => {
    const { buildQuery } = await load('functions/_lib/gdelt.js');
    assert.equal(buildQuery(['Maybank']), '"Maybank" sourcecountry:MY');
    assert.equal(buildQuery(['Maybank', 'Malayan Banking']), '("Maybank" OR "Malayan Banking") sourcecountry:MY');
    assert.equal(buildQuery(['AB', 'Ok']), null, 'terms under 3 characters cannot be searched');
    assert.equal(buildQuery(['Say "hi" (now)']), '"Say hi now" sourcecountry:MY', 'quotes and brackets are stripped so a name cannot change the query');
    assert.equal(buildQuery(Array.from({ length: 9 }, (_, i) => 'Brand' + i)).match(/ OR /g).length, 4, 'at most five names');
});

test('backfill: fetches one window, keeps only headlines naming the client, stores them untagged, and is repeatable', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const clientId = await setup(env, u.cookie);
    const q = [];
    globalThis.fetch = async (url) => { q.push(String(url)); return gdelt([
        art('Maybank posts record profit', '20240315T101500Z'),
        art('Maybank Islamic launches new sukuk', '20240316T101500Z'),   // excluded word
        art('Banks brace for rate cut', '20240317T101500Z'),            // does not name the client
        art('Mayban', '20240318T101500Z'),                               // not a whole-word match
        { title: 'No url', seendate: '20240319T101500Z' },
        art('MAYBANK dividend raised', '20240320T101500Z', 'www.bharian.com.my'),
    ]); };
    try {
        const plan = await api(env, 'backfill', 'GET', { cookie: u.cookie, qs: '?clientId=' + clientId });
        assert.equal(plan.status, 200);
        assert.equal(plan.body.windows.length, (await load("functions/_lib/gdelt.js")).quarterWindows(new Date()).length, "all time: one window per quarter since 2015");
        assert.equal(plan.body.windows.every((w) => !w.done), true);

        const w = plan.body.windows.find((x) => x.label === 'Q1 2024').index;
        const r = await api(env, 'backfill', 'POST', { cookie: u.cookie, body: { clientId, action: 'fetch', window: w } });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal(r.body.ok, true);
        assert.deepEqual([r.body.found, r.body.matched, r.body.added], [6, 2, 2]);
        assert.match(q[0], /startdatetime=20240101000000/);
        assert.match(q[0], /enddatetime=20240331235959/);
        assert.match(decodeURIComponent(q[0].replace(/\+/g, ' ')), /"Maybank" sourcecountry:MY/);

        const rows = env.sql.prepare("SELECT title, source, classified, query, published_at FROM items WHERE query = 'history' ORDER BY published_at").all();
        assert.deepEqual(rows.map((x) => x.title), ['Maybank posts record profit', 'MAYBANK dividend raised']);
        assert.deepEqual(rows.map((x) => x.source), ['thestar.com.my', 'bharian.com.my'], 'outlet domain, www removed');
        assert.equal(rows[0].classified, 0);
        assert.equal(rows[0].published_at, Date.UTC(2024, 2, 15, 10, 15) / 1000);

        const after = await api(env, 'backfill', 'GET', { cookie: u.cookie, qs: '?clientId=' + clientId });
        assert.equal(after.body.windows[w].done, true);
        assert.equal(after.body.windows[w].added, 2);
        assert.equal(after.body.untagged, 2);

        // The source allows one request every 5 seconds: a second step straight away is told to wait.
        const quick = await api(env, 'backfill', 'POST', { cookie: u.cookie, body: { clientId, action: 'fetch', window: w } });
        assert.equal(quick.body.retry, true);
        assert.ok(quick.body.retryAfter > 0);
        env.sql.prepare("UPDATE meta SET value = '0' WHERE key = 'last_gdelt'").run();
        const again = await api(env, 'backfill', 'POST', { cookie: u.cookie, body: { clientId, action: 'fetch', window: w } });
        assert.equal(again.body.added, 0, 'the same window twice adds nothing new');
        assert.equal(env.sql.prepare("SELECT COUNT(*) n FROM items WHERE query = 'history'").get().n, 2);
    } finally { globalThis.fetch = realFetch; }
});

test('backfill: source problems are reported as retryable, not as a crash', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const clientId = await setup(env, u.cookie);
    const post = (window = 0) => api(env, 'backfill', 'POST', { cookie: u.cookie, body: { clientId, action: 'fetch', window } });
    const reset = () => env.sql.prepare("DELETE FROM meta WHERE key = 'last_gdelt'").run();
    try {
        globalThis.fetch = async () => ({ ok: true, text: async () => 'Please limit requests to one every 5 seconds.' });
        let r = await post(); assert.deepEqual([r.status, r.body.ok, r.body.retry], [200, false, true]);
        reset();
        globalThis.fetch = async () => { throw new Error('network'); };
        r = await post(); assert.deepEqual([r.body.ok, r.body.retry], [false, true]);
        reset();
        globalThis.fetch = async () => ({ ok: true, text: async () => 'The query was too short.' });
        r = await post(); assert.deepEqual([r.body.ok, r.body.retry], [false, false], 'a bad query is not retried forever');
        const plan = await api(env, 'backfill', 'GET', { cookie: u.cookie, qs: '?clientId=' + clientId });
        assert.equal(plan.body.windows[0].done, false, 'a failed window is not marked done');
        // capped windows are flagged
        reset();
        globalThis.fetch = async () => gdelt(Array.from({ length: 250 }, (_, i) => art('Maybank story ' + i, '20260901T000000Z')));
        r = await post(1); assert.equal(r.body.capped, true); assert.equal(r.body.added, 250);
    } finally { globalThis.fetch = realFetch; }
});

test('backfill: validation, tenant isolation, rate limit and AI tagging of the client\'s own backlog', async () => {
    const env = makeEnv({ ai: { run: async (_m, input) => {
        const n = (input.messages[1].content.match(/^\d+\. /gm) || []).length;
        return { response: JSON.stringify({ results: Array.from({ length: n }, (_, i) => ({ i, sector: 'Banking & Finance', sentiment: 'Negative', audience: 'Investors & Markets' })) }) };
    } } });
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const clientId = await setup(env, a.cookie);
    await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('No Watchlist') }); // wanted for its side effect: a client that has no watchlist
    const post = (cookie, body) => api(env, 'backfill', 'POST', { cookie, body });

    assert.equal((await post(a.cookie, { action: 'fetch', window: 0 })).status, 400, 'clientId required');
    assert.equal((await post(b.cookie, { clientId, action: 'fetch', window: 0 })).status, 404, 'another organisation\'s client');
    assert.equal((await api(env, 'backfill', 'GET', { cookie: b.cookie, qs: '?clientId=' + clientId })).status, 404);
    assert.equal((await post(a.cookie, { clientId, action: 'nope' })).status, 400);
    assert.equal((await post(a.cookie, { clientId, action: 'fetch', window: 99 })).status, 400);
    assert.equal((await post(a.cookie, { clientId, action: 'fetch', window: 'x' })).status, 400);

    const now = Math.floor(Date.now() / 1000);
    const ins = env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, query, classified) VALUES (?,?,?,?,?,?,?,0)");
    for (let i = 0; i < 40; i++) ins.run('m' + i, 'Maybank story ' + i, 'https://x.example/m' + i, 'X', now - i * 86400, now, 'history');
    ins.run('o1', 'Unrelated story', 'https://x.example/o1', 'X', now, now, 'history');
    let r = await post(a.cookie, { clientId, action: 'tag' });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.tagged, r.body.untagged], [36, 4], 'tags up to 36 per step, newest first, and reports what is left');
    r = await post(a.cookie, { clientId, action: 'tag' });
    assert.deepEqual([r.body.tagged, r.body.untagged], [4, 0]);
    assert.equal(env.sql.prepare("SELECT classified FROM items WHERE id = 'o1'").get().classified, 0, 'other people\'s headlines are not tagged on this client\'s behalf');
    assert.equal(env.sql.prepare("SELECT sentiment FROM items WHERE id = 'm0'").get().sentiment, 'Negative');

    for (let i = 0; i < 200; i++) await post(a.cookie, { clientId, action: 'tag' });
    assert.equal((await post(a.cookie, { clientId, action: 'tag' })).status, 429, 'hourly step limit');
    assert.equal((await post(b.cookie, { clientId: (await setup(env, b.cookie, 'Other')), action: 'tag' })).status, 200, 'the limit is per organisation');
});

test('reputation: every stored mention for three years, tenant-scoped, with corrected tags and limits', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const clientId = await setup(env, a.cookie);
    const bare = (await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Bare Client') })).body.id;
    const now = Math.floor(Date.now() / 1000), yr = 365 * 86400;
    const ins = env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, query, classified, sentiment, sector) VALUES (?,?,?,?,?,?,?,1,?,?)");
    ins.run('n1', 'Maybank posts record profit', 'https://x/1', 'The Edge', now - 86400, now, 'f', 'Positive', 'Banking & Finance');
    ins.run('n2', 'Maybank hit by outage', 'https://x/2', 'FMT', now - 2 * yr, now, 'history', 'Negative', 'Banking & Finance');
    ins.run('n3', 'Maybank old news', 'https://x/3', 'FMT', now - 3.5 * yr, now, 'history', 'Neutral', null);
    ins.run('n4', 'Maybank Islamic news', 'https://x/4', 'FMT', now - 86400, now, 'f', 'Neutral', null);
    ins.run('n5', 'Unrelated', 'https://x/5', 'FMT', now - 86400, now, 'f', 'Neutral', null);

    const get = (cookie, id, qs = '') => api(env, 'reputation', 'GET', { cookie, qs: `?clientId=${id}${qs}` });
    const r = await get(a.cookie, clientId);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.items.map((x) => x.id), ['n1', 'n2'], 'three years of mentions, newest first; the exclusion and the 3.5-year-old story are out');
    assert.equal(r.body.total, 2);
    assert.equal(r.body.oldest, now - 2 * yr);
    assert.deepEqual(Object.keys(r.body.items[0]).sort(), ['id', 'kind', 'publishedAt', 'reviewed', 'risk', 'riskConf', 'sector', 'sentiment', 'source', 'title', 'url']);
    assert.equal((await get(a.cookie, clientId, '&years=5')).body.total, 3, 'a longer period finds the older story');

    assert.equal((await get(b.cookie, clientId)).status, 404);
    assert.ok(Array.isArray((await get(a.cookie, bare)).body.items), 'a client with no watchlist is searched by its name');
    assert.equal((await api(env, 'reputation', 'GET', { cookie: a.cookie })).status, 400);

    // this organisation's own correction is shown; another organisation still sees the AI tag
    await api(env, 'tag-reviews', 'POST', { cookie: a.cookie, body: { kind: 'news', itemId: 'n1', field: 'sentiment', value: 'Negative' } });
    assert.equal((await get(a.cookie, clientId)).body.items[0].sentiment, 'Negative');
});

test('client coverage: a three-year window, bucketed by month so the chart stays readable', async () => {
    const { analyze } = await load('functions/_lib/watchlist.js');
    const NOW = Date.UTC(2026, 10, 18, 12) / 1000;
    const row = (title, daysAgo, sentiment = 'Positive') => ({ kind: 'news', id: title, title, url: 'https://x/' + title, source: 'S', publishedAt: NOW - daysAgo * 86400, sentiment });
    const wl = { include: ['Maybank'], exclude: [], competitors: [] };
    const rows = [row('Maybank a', 1), row('Maybank b', 40), row('Maybank c', 41), row('Maybank d', 700), row('Maybank e', 1090)];

    const short = analyze(rows, wl, { days: 30, now: NOW });
    assert.equal(short.granularity, 'day');
    assert.equal(short.byDay.length, 30);

    const long = analyze(rows, wl, { days: 1095, now: NOW });
    assert.equal(long.granularity, 'month');
    assert.equal(long.mentions, 5);
    assert.equal(long.byDay.reduce((s, d) => s + d.n, 0), 5, 'every mention lands in a month');
    assert.equal(long.byDay.at(-1).day, '2026-11');
    assert.equal(long.byDay[0].day, '2023-11', 'the first bar is the month three years ago');
    assert.equal(long.byDay.length, 37, 'consecutive months, none skipped, including empty ones');
    assert.deepEqual(long.byDay.map((d) => d.day), [...long.byDay.map((d) => d.day)].sort());
    assert.equal(new Set(long.byDay.map((d) => d.day)).size, 37);

    // the API accepts three years and returns older mentions
    const env = makeEnv();
    const u = await signUp(env);
    const clientId = await setup(env, u.cookie);
    const now = Math.floor(Date.now() / 1000);
    env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, query, classified, sentiment) VALUES ('old','Maybank old story','https://x/old','X',?,?,'history',1,'Negative')").run(now - 900 * 86400, now);
    const get = (days) => api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: `?clientId=${clientId}&days=${days}` });
    assert.equal((await get(90)).body.coverage.mentions, 0, 'not in the last 90 days');
    const three = (await get(1095)).body;
    assert.equal(three.days, 1095);
    assert.equal(three.coverage.mentions, 1, 'found within three years');
    assert.equal(three.coverage.granularity, 'month');
    assert.equal((await get(99999)).body.days, 36500, 'longer requests are capped at "all time"');
});

test('measure: reports and objectives can span three years', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const clientId = await setup(env, u.cookie);
    const now = Math.floor(Date.now() / 1000);
    env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, query, classified, sentiment, audience) VALUES ('old1','Maybank old story','https://x/old1','X',?,?,'history',1,'Positive','Investors & Markets')").run(now - 800 * 86400, now);
    const report = (days) => api(env, 'report', 'GET', { cookie: u.cookie, qs: `?clientId=${clientId}&days=${days}` });

    assert.equal((await report(90)).body.outputs.articles, 0, 'not within 90 days');
    const three = await report(1095);
    assert.equal(three.body.days, 1095);
    assert.equal(three.body.outputs.articles, 1, 'a story from over two years ago counts in a three-year report');
    assert.equal(three.body.outcomes.netSentiment, 100);
    assert.equal((await report(99999)).body.days, 36500, 'capped at all time');
    // the organisation-wide report too
    assert.equal((await api(env, 'report', 'GET', { cookie: u.cookie, qs: '?days=1095' })).body.outputs.articles, 1);

    const obj = (days) => api(env, 'objectives', 'POST', { cookie: u.cookie, body: { name: 'Long view', metric: 'volume', comparator: 'atleast', target: 1, days, clientId } });
    assert.equal((await obj(1095)).status, 200, 'a three-year objective window is allowed, and so is all time');
    assert.equal((await obj(36501)).status, 400);
    assert.equal((await obj(0)).status, 400);
    const o = (await api(env, 'objectives', 'GET', { cookie: u.cookie, qs: '?clientId=' + clientId })).body;
    const made = (o.objectives || o).find((x) => x.days === 1095);
    assert.deepEqual([made.value, made.status], [1, 'Met'], 'the objective is measured over its full window');
});

test('backfill: only an organisation owner can run it (it spends shared quotas); members can still read the plan and the timeline', async () => {
    const env = makeEnv({ ai: { run: async () => ({ response: '{"results":[]}' }) } });
    const owner = await signUp(env, { orgName: 'Agency A' });
    const clientId = await setup(env, owner.cookie);
    const { tokenFromLink } = await import('./helpers.js');
    const inv = await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'mia@example.com', role: 'member' } });
    const accepted = await api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(inv.body.link, 'invite'), name: 'Mia', password: 'member-password-1' } });
    const member = accepted.cookie;

    for (const body of [{ clientId, action: 'fetch', window: 0 }, { clientId, action: 'tag' }]) {
        const r = await api(env, 'backfill', 'POST', { cookie: member, body });
        assert.equal(r.status, 403, JSON.stringify(body));
    }
    assert.equal(env.sql.prepare("SELECT COUNT(*) n FROM meta WHERE key = 'last_gdelt'").get().n, 0, 'a refused member request spends nothing');
    assert.equal((await api(env, 'backfill', 'GET', { cookie: member, qs: '?clientId=' + clientId })).status, 200, 'reading the plan is fine');
    assert.equal((await api(env, 'reputation', 'GET', { cookie: member, qs: '?clientId=' + clientId })).status, 200, 'so is the timeline');
    assert.equal((await api(env, 'backfill', 'POST', { cookie: owner.cookie, body: { clientId, action: 'tag' } })).status, 200, 'the owner can run it');
});
