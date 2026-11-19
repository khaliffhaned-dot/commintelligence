import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { clusterHeadlines } from '../functions/_lib/cluster.js';

const NOW = Math.floor(Date.now() / 1000);
const row = (title, source, mins = 0) => ({ title, source, url: 'https://x/' + encodeURIComponent(source + title), publishedAt: NOW - mins * 60 });

test('cluster: the same wire story across outlets collapses to one, newest first, with the others listed', () => {
    const rows = [
        row('Zambry defends official secrets decision in Parliament', 'Berita Harian', 10),
        row('Zambry defends official secrets decision in parliament', 'Harian Metro', 25),
        row('ZAMBRY DEFENDS OFFICIAL SECRETS DECISION IN PARLIAMENT', 'NST', 40),
        row('Badminton: Lee wins at home', 'The Star', 5),
    ];
    const out = clusterHeadlines(rows);
    assert.equal(out.length, 2, 'the three Zambry copies become one; badminton stays separate');
    const zambry = out.find((o) => /Zambry/i.test(o.title));
    assert.equal(zambry.source, 'Berita Harian', 'the newest copy leads');
    assert.equal(zambry.duplicates, 2);
    assert.deepEqual(zambry.alsoIn.map((a) => a.source), ['Harian Metro', 'NST']);
});

test('cluster: different stories stay separate, and the same outlet twice is not double-counted as another outlet', () => {
    const rows = [
        row('Ringgit strengthens against the US dollar on trade data today', 'The Edge', 5),
        row('Ringgit strengthens against the US dollar on trade data', 'The Edge', 30), // same outlet, near-identical rerun
        row('Floods displace thousands in Kelantan this week', 'FMT', 8),
    ];
    const out = clusterHeadlines(rows);
    assert.equal(out.length, 2);
    const ringgit = out.find((o) => /Ringgit/.test(o.title));
    assert.equal(ringgit.duplicates, 1, 'the two Edge copies group');
    assert.equal(ringgit.alsoIn.length, 0, 'but the same outlet is not listed as "also in"');
});

test('cluster: a story reprinted outside the two-day window is treated as a fresh story', () => {
    const rows = [
        row('Budget 2026 tabled in Dewan Rakyat with record allocation', 'Bernama', 0),
        { ...row('Budget 2026 tabled in Dewan Rakyat with record allocation', 'Bernama'), publishedAt: NOW - 5 * 86400 },
    ];
    const out = clusterHeadlines(rows);
    assert.equal(out.length, 2, 'five days apart is not the same news cycle');
});

test('cluster: short headlines only group when identical, not merely similar', () => {
    const out = clusterHeadlines([row('Market update', 'A', 1), row('Market report', 'B', 2), row('Market update', 'C', 3)]);
    assert.equal(out.length, 2, '"Market update" x2 group; "Market report" is its own');
});

const addItem = (env, id, title, source, mins = 0) =>
    env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified, sentiment) VALUES (?,?,?,?,?,?,1,?)')
        .run(id, title, 'https://n/' + id, source, NOW - mins * 60, NOW, 'Neutral');

test('feed: groups duplicate wire stories by default, and raw=1 returns every copy', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Feed Agency' });
    addItem(env, 'a', 'Cabinet approves new flood relief package for east coast', 'Bernama', 5);
    addItem(env, 'b', 'Cabinet approves new flood relief package for the east coast', 'NST', 20);
    addItem(env, 'c', 'Cabinet approves new flood-relief package for east coast', 'FMT', 35);
    addItem(env, 'd', 'Unrelated story about the national football team training', 'The Star', 8);

    const grouped = (await api(env, 'feed', 'GET', { cookie: u.cookie })).body.items;
    assert.equal(grouped.length, 2, 'three copies become one, plus the football story');
    const relief = grouped.find((i) => /flood/i.test(i.title));
    assert.equal(relief.duplicates, 2);
    assert.equal(relief.alsoIn.length, 2);

    const raw = (await api(env, 'feed', 'GET', { cookie: u.cookie, qs: '?raw=1' })).body.items;
    assert.equal(raw.length, 4, 'raw shows every copy');
    assert.ok(raw.every((i) => i.duplicates === undefined));
});

test('overview: the trend covers 7 days and the latest headlines are clustered', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Overview Agency' });
    addItem(env, 'x1', 'PM announces digital economy blueprint at summit today', 'Bernama', 10);
    addItem(env, 'x2', 'PM announces digital economy blueprint at summit', 'NST', 30);
    addItem(env, 'x3', 'Separate story on palm oil export duty review', 'The Edge', 50);
    const ov = (await api(env, 'overview', 'GET', { cookie: u.cookie })).body;
    assert.equal(ov.trendDays, 7);
    const blueprint = ov.latest.find((i) => /blueprint/i.test(i.title));
    assert.equal(blueprint.duplicates, 1, 'the two blueprint copies are one headline on the dashboard');
    assert.ok(ov.latest.length >= 2);
});
