import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { api, makeEnv, bizSignUp, site } from './helpers.js';
import { sha256 } from '../functions/_lib/intel.js';
import { PORTFOLIO_MAX_CLIENTS } from '../functions/_lib/portfolio.js';
import { ROUTES } from '../functions/api/v1/_registry.js';
import * as mw from '../functions/api/_middleware.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const I = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../coverage-insights.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const { portfolioFlags, attentionScore, sortPortfolio, portfolioSummary, sparkPath } = I;

const DAY = 86400;
const NOW = Math.floor(Date.now() / 1000);
const ymd = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
const at = (daysAgo, hour = 12) => Math.floor(Date.parse(ymd(NOW - daysAgo * DAY) + 'T00:00:00Z') / 1000) + hour * 3600;

let n = 0;
const seed = (env, rows) => {
    const ins = env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment) VALUES (?,?,?,?,?,?,?,?,?)');
    env.sql.exec('BEGIN');
    for (const r of rows) { n++; ins.run('pf' + n, r.title, 'https://news.my/' + n, r.source || 'The Edge', r.at, NOW, 'f', 1, r.sentiment ?? null); }
    env.sql.exec('COMMIT');
};
let members = 0;
async function addMember(env, org, role = 'member') {
    const id = crypto.randomUUID(), token = 'tok-' + id;
    env.sql.prepare('INSERT INTO users (id, email, name, password_hash, salt, created_at, email_verified_at) VALUES (?,?,?,?,?,?,?)').run(id, `pf${++members}-${id.slice(0, 4)}@example.com`, 'Member', 'ab'.repeat(32), '00'.repeat(16), NOW, NOW);
    env.sql.prepare('INSERT INTO memberships (user_id, org_id, role) VALUES (?,?,?)').run(id, org.id, role);
    env.sql.prepare('INSERT INTO sessions (token_hash, user_id, org_id, created_at, expires_at, last_used_at) VALUES (?,?,?,?,?,?)').run(await sha256(token), id, org.id, NOW, NOW + 99999, NOW);
    return { id, cookie: 'session=' + token };
}
const mk = async (env, u, name) => (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site(name) })).body.id;
const get = (env, who, qs = '') => api(env, 'client-coverage', 'GET', { cookie: who.cookie, qs: `?portfolio=1${qs}` });

// ---- the endpoint ----

test('overview: one row per client for the period and the one before, with counts, sentiment, a per-day line and the latest negative story', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Agency' });
    const a = await mk(env, u, 'Maybank'), b = await mk(env, u, 'Petronas'), c = await mk(env, u, 'Quietcorp');
    seed(env, [
        { title: 'Maybank profit jumps', at: at(1), sentiment: 'Positive' },
        { title: 'Maybank fined by regulator', at: at(2), sentiment: 'Negative', source: 'Harian' },
        { title: 'Maybank apology after outage', at: at(3), sentiment: 'Negative' },
        { title: 'Maybank last week A', at: at(9), sentiment: 'Positive' },
        { title: 'Petronas wins contract', at: at(4), sentiment: 'Positive' },
        { title: 'Petronas ten days ago', at: at(10), sentiment: 'Neutral' },
        { title: 'Unrelated palm oil story', at: at(2) },
    ]);
    const r = await get(env, u, '&days=7');
    assert.equal(r.status, 200);
    assert.equal(r.body.days, 7);
    assert.equal(r.body.total, 3);
    assert.equal(r.body.capped, false);
    assert.deepEqual(r.body.clients.map((x) => x.name), ['Maybank', 'Petronas', 'Quietcorp'], 'by name');
    const m = r.body.clients.find((x) => x.id === a);
    assert.deepEqual([m.mentions, m.positive, m.negative, m.tagged, m.netSentiment], [3, 1, 2, 3, -33]);
    assert.deepEqual(m.previous, { mentions: 1, negative: 0, tagged: 1, netSentiment: 100 });
    assert.equal(m.series.length, 7);
    assert.equal(m.series.reduce((x, y) => x + y, 0), 3, 'the line adds up to the mentions');
    assert.equal(m.latestNegative.title, 'Maybank fined by regulator', 'the newest negative one');
    assert.match(m.latestNegative.url, /^https:\/\/news\.my\//);
    assert.equal(m.partial, false);
    const p = r.body.clients.find((x) => x.id === b);
    assert.deepEqual([p.mentions, p.previous.mentions], [1, 1]);
    assert.equal(p.latestNegative, null);
    const q = r.body.clients.find((x) => x.id === c);
    assert.deepEqual([q.mentions, q.previous.mentions, q.series.every((v) => v === 0)], [0, 0, true]);
    assert.equal((await get(env, u, '&days=30')).body.days, 30);
});

test('overview: only 7 or 30 days, limited per organisation, and signed in only', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Agency' });
    await mk(env, u, 'Maybank');
    assert.equal((await get(env, u, '&days=14')).status, 400);
    assert.equal((await api(env, 'client-coverage', 'GET', { qs: '?portfolio=1' })).status, 401);
    let last;
    for (let i = 0; i < 31; i++) last = await get(env, u);
    assert.equal(last.status, 429, 'the 31st request in an hour');
});

test('overview: what a person may see is what they get. Restricted clients are left out for people not on the list; archived clients and other organisations never appear', async () => {
    const env = makeEnv();
    const owner = await bizSignUp(env, { orgName: 'Access Agency' });
    const allowed = await addMember(env, owner.org), denied = await addMember(env, owner.org);
    await mk(env, owner, 'Open Client');
    const secret = await mk(env, owner, 'Secret Client');
    const gone = await mk(env, owner, 'Archived Client');
    await api(env, 'clients', 'PATCH', { cookie: owner.cookie, qs: '?id=' + secret, body: { restricted: true, accessUserIds: [allowed.id] } });
    await api(env, 'clients', 'DELETE', { cookie: owner.cookie, qs: '?id=' + gone });
    const other = await bizSignUp(env, { orgName: 'Other Agency' });
    await mk(env, other, 'Other Agency Client');
    const names = async (who) => (await get(env, who)).body.clients.map((c) => c.name);
    assert.deepEqual(await names(owner), ['Open Client', 'Secret Client']);
    assert.deepEqual(await names(allowed), ['Open Client', 'Secret Client']);
    assert.deepEqual(await names(denied), ['Open Client']);
    assert.deepEqual(await names(other), ['Other Agency Client']);
});

test('overview: many clients are read in a few batches (not a round trip each), and the list is capped with a note of how many there are', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Big Agency' });
    for (let i = 0; i < PORTFOLIO_MAX_CLIENTS + 2; i++) await mk(env, u, 'Client Number ' + String(i).padStart(2, '0'));
    seed(env, [{ title: 'Client Number 03 launches', at: at(1), sentiment: 'Positive' }]);
    let batches = 0, statements = 0;
    const batch = env.DB.batch;
    env.DB.batch = async (list) => { batches++; statements += list.length; return batch(list); };
    const r = await get(env, u);
    assert.equal(r.body.clients.length, PORTFOLIO_MAX_CLIENTS);
    assert.equal(r.body.total, PORTFOLIO_MAX_CLIENTS + 2);
    assert.equal(r.body.capped, true);
    assert.equal(statements, PORTFOLIO_MAX_CLIENTS * 2, 'two queries per client');
    assert.equal(batches, Math.ceil((PORTFOLIO_MAX_CLIENTS * 2) / 30), 'sent in chunks of 30');
    assert.equal(r.body.clients.find((c) => c.name === 'Client Number 03').mentions, 1);
});

test('overview cache: reused for a few minutes per person, refresh skips it, and another person has their own copy', async () => {
    const kv = new Map();
    const CACHE = { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => { kv.set(k, v); } };
    const env = makeEnv({ extra: { CACHE } });
    const owner = await bizSignUp(env, { orgName: 'Cache Agency' });
    const other = await addMember(env, owner.org);
    await mk(env, owner, 'Maybank');
    seed(env, [{ title: 'Maybank first', at: at(1) }]);
    assert.equal((await get(env, owner)).body.clients[0].mentions, 1);
    seed(env, [{ title: 'Maybank second', at: at(1) }]);
    assert.equal((await get(env, owner)).body.clients[0].mentions, 1, 'served from the cache');
    assert.equal((await get(env, owner, '&refresh=1')).body.clients[0].mentions, 2, 'refresh reads again');
    assert.equal((await get(env, other)).body.clients[0].mentions, 2, 'another person is not served the first person\'s copy');
    const keys = [...kv.keys()];
    assert.equal(keys.length, 2);
    assert.ok(keys.every((k) => k.startsWith(`portfolio:${owner.org.id}/`)), 'keys start with the organisation');
    assert.notEqual(keys[0], keys[1]);
});

test('overview CSV: one line per client, spreadsheet formulas defused, written to the audit log', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Agency' });
    await mk(env, u, '=Evil Client');
    await mk(env, u, 'Maybank');
    seed(env, [{ title: 'Maybank profit jumps', at: at(1), sentiment: 'Positive' }, { title: 'Maybank earlier', at: at(9), sentiment: 'Negative' }]);
    const request = new Request('https://app.example.com/api/client-coverage?portfolio=1&days=7&export=csv', { headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'CF-Connecting-IP': '10.8.8.8' } });
    const data = {};
    const res = await mw.onRequest({ request, env, data, next: () => ROUTES['/api/client-coverage'].onRequestGet({ request, env, data }) });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('Content-Type'), /text\/csv/);
    assert.match(res.headers.get('Content-Disposition'), /^attachment; filename="coverage-all-clients-\d{4}-\d{2}-\d{2}_7d\.csv"$/);
    const lines = (await res.text()).replace(/^﻿/, '').split('\r\n').filter(Boolean);
    assert.equal(lines[0], 'Client,Industry,Period starts (UTC),Days,Mentions,Mentions before,Change %,Positive,Neutral,Negative,Net sentiment,Net sentiment before,Covers only the newest stories');
    assert.equal(lines.length, 3);
    assert.ok(lines[1].startsWith("'=Evil Client,"), 'a formula in a client name is defused');
    assert.match(lines[2], /^Maybank,.*,7,1,1,0,1,0,0,100,-100,$/);
    assert.match(env.sql.prepare("SELECT detail FROM audit_log WHERE action = 'coverage.export'").get().detail, /^2 clients, 7 days from /);
});

// ---- the rules ----

const row = (o = {}) => ({ id: 'x', name: 'Client', mentions: 10, positive: 5, neutral: 2, negative: 3, tagged: 10, netSentiment: 20, previous: { mentions: 10, negative: 3, tagged: 10, netSentiment: 20 }, series: [1, 2, 3], ...o });

test('flags: quiet and steady says nothing; each rule says what it saw; bad news comes first', () => {
    assert.deepEqual(portfolioFlags(row()), []);
    assert.deepEqual(portfolioFlags(row({ negative: 8 })).map((f) => [f.tone, f.text]), [['bad', 'Negative up from 3 to 8']]);
    const worse = portfolioFlags(row({ negative: 8, netSentiment: -30, mentions: 25 }));
    assert.deepEqual(worse.map((f) => f.text), ['Negative up from 3 to 8', 'Sentiment down 50 points', 'Coverage up 150%']);
    assert.deepEqual(portfolioFlags(row({ netSentiment: 40 })).map((f) => [f.tone, f.text]), [['good', 'Sentiment up 20 points']]);
    assert.equal(portfolioFlags(row({ mentions: 0, negative: 0, tagged: 0, netSentiment: null }))[0].text, 'No coverage, after 10 before');
    assert.equal(portfolioFlags(row({ mentions: 12 })).length, 0, 'a small change is not news');
    assert.equal(portfolioFlags(row({ netSentiment: -30, tagged: 3 })).some((f) => /Sentiment/.test(f.text)), false, 'too few tagged to say');
    assert.deepEqual(portfolioFlags(row({ previous: null, negative: 5, tagged: 10 })).map((f) => f.text), ['5 negative of 10 tagged'], 'with nothing to compare, a high share of negative still shows');
    assert.deepEqual(portfolioFlags(row({ previous: null, partial: true })).map((f) => f.text), ['Only the newest stories were read']);
});

test('ranking: bad news first, then more negative stories; summary counts what needs a look; sort by mentions or name', () => {
    const calm = row({ id: 'calm', name: 'Calm Co', mentions: 40, negative: 1 });
    const hot = row({ id: 'hot', name: 'Hot Co', mentions: 5, negative: 9, netSentiment: -50 });
    const warm = row({ id: 'warm', name: 'Warm Co', mentions: 12, negative: 4 });
    assert.ok(attentionScore(hot) > attentionScore(warm) && attentionScore(warm) > attentionScore(calm));
    assert.deepEqual(sortPortfolio([calm, warm, hot]).map((r) => r.id), ['hot', 'warm', 'calm'], 'worst first');
    assert.deepEqual(sortPortfolio([calm, warm, hot], 'mentions').map((r) => r.id), ['calm', 'warm', 'hot']);
    assert.deepEqual(sortPortfolio([hot, warm, calm], 'name').map((r) => r.id), ['calm', 'hot', 'warm']);
    const s = portfolioSummary([calm, warm, hot, row({ mentions: 0, negative: 0, previous: null })]);
    assert.deepEqual([s.clients, s.withCoverage, s.mentions, s.negative, s.needAttention, s.comparedClients, s.previousMentions], [4, 3, 57, 14, 1, 3, 30]);
    assert.equal(portfolioSummary([]).previousMentions, null);
});

test('sparkline: a path through the points, the last point for the dot, flat at the bottom when there is nothing', () => {
    const s = sparkPath([0, 2, 4], 84, 28, 3);
    assert.equal(s.d, 'M3 25L42 14L81 3');
    assert.deepEqual(s.last, { x: 81, y: 3 });
    assert.equal(sparkPath([0, 0, 0], 84, 28, 3).d, 'M3 25L42 25L81 25');
    assert.equal(sparkPath([]).d, '');
    assert.equal(sparkPath([5]).d, 'M3 3');
});

test('the screen: All Clients is in the menu beside Client Coverage, loads the overview, and opens a client\'s coverage', () => {
    const tsx = read('../index.tsx'), css = read('../index.css');
    assert.match(tsx, /data-view="client-coverage-view">Client Coverage<\/a><\/li>\s*<li><a class="sub-nav-item" data-view="client-portfolio-view">All Clients<\/a>/);
    assert.match(tsx, /<div id="client-portfolio-view" class="view view-hidden"><\/div>/);
    assert.match(tsx, /'client-portfolio-view': \(\) => renderPortfolioView\(\)/);
    for (const t of [/api\/client-coverage\?portfolio=1&days=/, /&refresh=1/, /&export=csv/, /Needs attention first/, /Latest negative:/, /data-open-client/, /switchView\('client-coverage-view'\)/, /Showing the first \$\{rows\.length\} of \$\{data\.total\} clients/]) assert.match(tsx, t);
    assert.match(css, /\.pf-grid \{/);
});
