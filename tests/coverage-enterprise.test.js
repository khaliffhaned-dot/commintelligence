import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { api, makeEnv, signUp, site } from './helpers.js';
import { findMentions, fetchCandidates, analyze, summarize } from '../functions/_lib/watchlist.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const I = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../coverage-insights.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const { coverageInsights, deltaText, pointsText, pctChange } = I;

const DAY = 86400;
const NOW = Math.floor(Date.now() / 1000);
const ymd = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
const at = (daysAgo, hour = 12) => Math.floor(Date.parse(ymd(NOW - daysAgo * DAY) + 'T00:00:00Z') / 1000) + hour * 3600;

let n = 0;
const seed = (env, rows) => {
    const ins = env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment) VALUES (?,?,?,?,?,?,?,?,?)');
    env.sql.exec('BEGIN');
    for (const r of rows) { n++; ins.run('e' + n, r.title, 'https://news.my/' + n, r.source || 'The Edge', r.at, NOW, 'f', 1, r.sentiment ?? null); }
    env.sql.exec('COMMIT');
};
async function setup(name = 'Maybank') {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Agency' });
    const id = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site(name) })).body.id;
    return { env, u, id, get: (qs) => api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: `?clientId=${id}${qs}` }) };
}

// ---- fixes ----

test('matching: a Tamil term is not found halfway through a longer word (vowel signs are part of the word); whole words still match, and so do Chinese and Malay names', () => {
    const wl = { include: ['மலேசிய'], exclude: [], competitors: [] };
    const rows = [{ title: 'மலேசியா பொருளாதாரம்' }, { title: 'மலேசிய அரசு அறிவிப்பு' }, { title: 'x' }];
    assert.deepEqual(findMentions(rows, wl).mentions.map((m) => m.title), ['மலேசிய அரசு அறிவிப்பு'], 'only the whole word');
    assert.equal(findMentions([{ title: 'Pengerusi Maybank berkata' }], { include: ['maybank'], exclude: [], competitors: [] }).mentions.length, 1);
    assert.equal(findMentions([{ title: '马来亚银行宣布新计划' }], { include: ['马来亚银行'], exclude: [], competitors: [] }).mentions.length, 1);
    assert.equal(findMentions([{ title: 'Maybanking sector' }], { include: ['Maybank'], exclude: [], competitors: [] }).mentions.length, 0, 'a longer Latin word is still not a match');
    // an accent written as a separate character is part of the word too
    assert.equal(findMentions([{ title: 'Cafés open late' }], { include: ['Cafe'], exclude: [], competitors: [] }).mentions.length, 0);
});

test('truncation: when one source is cut by the row cap, "covered back to" is as far back as that source reached, and the other source is trimmed to the same stretch', async () => {
    const { env, id, get } = await setup();
    // 5000 newest Maybank stories (the cap), all inside the last 20 days; one older story from the same source is cut off.
    const rows = Array.from({ length: 5000 }, (_, i) => ({ title: 'Maybank story ' + i, at: at(1) - i * 300 }));
    const cutAt = Math.min(...rows.map((r) => r.at));
    seed(env, rows);
    env.sql.prepare("INSERT INTO social_posts (id, channel, text, url, label, published_at, fetched_at, classified) VALUES ('old1','reddit','Maybank thread from long ago','https://r/1','r/malaysia',?,?,1)").run(at(25), NOW);
    env.sql.prepare("INSERT INTO social_posts (id, channel, text, url, label, published_at, fetched_at, classified) VALUES ('new1','reddit','Maybank thread this week','https://r/2','r/malaysia',?,?,1)").run(at(1, 20), NOW);
    const r = await get('&days=60');
    assert.equal(r.status, 200);
    const cov = r.body.coverage;
    assert.equal(cov.truncated, true);
    assert.equal(cov.coveredFrom, cutAt, 'the cut source\'s reach, not the oldest row of any source');
    assert.equal(cov.social, 1, 'the older social post is outside what was really covered, so it is not counted');
    assert.equal(cov.previous, null, 'a cut-short period is never compared');
    const direct = await fetchCandidates(env.DB, { include: ['Maybank'], exclude: [], competitors: [] }, NOW - 60 * DAY, r.body.client && (await env.DB.prepare('SELECT org_id FROM clients WHERE id = ?').bind(id).first()).org_id);
    assert.equal(direct.coveredFrom, cutAt);
    assert.ok(direct.every((x) => x.publishedAt >= cutAt));
});

// ---- comparison with the period before ----

test('previous period: the same length, just before, with its own counts; none for "all time"', async () => {
    const { env, get } = await setup();
    seed(env, [
        { title: 'Maybank now A', at: at(2), sentiment: 'Negative' }, { title: 'Maybank now B', at: at(3), sentiment: 'Negative' }, { title: 'Maybank now C', at: at(5), sentiment: 'Positive' },
        { title: 'Maybank before A', at: at(12), sentiment: 'Positive' }, { title: 'Maybank before B', at: at(15), sentiment: 'Positive' },
        { title: 'Maybank before C', at: at(18), sentiment: 'Positive' }, { title: 'Maybank before D', at: at(19), sentiment: 'Neutral' },
        { title: 'Maybank long ago', at: at(40), sentiment: 'Negative' },
    ]);
    const r = await get('&days=10');
    assert.equal(r.body.coverage.mentions, 3);
    const p = r.body.coverage.previous;
    assert.deepEqual([p.mentions, p.positive, p.neutral, p.negative, p.tagged, p.netSentiment], [4, 3, 1, 0, 4, 75]);
    assert.match(p.from, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal((await get('&days=36500')).body.coverage.previous, null);
    const custom = await get(`&from=${ymd(at(10))}&to=${ymd(at(1))}`);
    assert.equal(custom.body.coverage.previous.mentions >= 0, true, 'custom dates compare with the same number of days before');
});

test('summarize: counts mentions and sentiment, and each competitor', () => {
    const rows = [{ title: 'Maybank wins', sentiment: 'Positive' }, { title: 'Maybank and CIMB', sentiment: 'Negative' }, { title: 'CIMB only', sentiment: 'Neutral' }, { title: 'Maybank untagged' }];
    const s = summarize(rows, { include: ['Maybank'], exclude: [], competitors: [{ name: 'CIMB', terms: ['CIMB'] }] });
    assert.deepEqual([s.mentions, s.positive, s.negative, s.tagged, s.netSentiment], [3, 1, 1, 2, 0]);
    assert.deepEqual(s.competitors, [{ name: 'CIMB', mentions: 2 }]);
    assert.equal(summarize([], { include: ['x1'], exclude: [], competitors: [] }).netSentiment, null);
});

// ---- export ----

test('CSV export: every mention in the period, spreadsheet formulas defused, a clean file name, written to the audit log; a viewer may export what they may read; another organisation may not', async () => {
    const { env, u, id } = await setup('Maybank');
    seed(env, [
        { title: '=HYPERLINK("http://evil.example","Maybank click")', at: at(2), sentiment: 'Negative', source: '+Sneaky Source' },
        { title: 'Maybank, "quoted" results\nsecond line', at: at(3), sentiment: 'Positive' },
        { title: 'Unrelated palm oil', at: at(3) },
        { title: 'Maybank last year', at: at(300) },
    ]);
    // the test helper parses JSON, so the route is called directly to read the file as text
    const { ROUTES } = await import('../functions/api/v1/_registry.js');
    const mw = await import('../functions/api/_middleware.js');
    const request = new Request(`https://app.example.com/api/client-coverage?clientId=${id}&days=30&export=csv`, { headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'CF-Connecting-IP': '10.9.9.9' } });
    const data = {};
    const out = await mw.onRequest({ request, env, data, next: () => ROUTES['/api/client-coverage'].onRequestGet({ request, env, data }) });
    assert.equal(out.status, 200);
    assert.match(out.headers.get('Content-Type'), /text\/csv/);
    assert.match(out.headers.get('Content-Disposition'), /^attachment; filename="coverage-Maybank-\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.csv"$/);
    assert.equal(out.headers.get('X-Rows-Truncated'), '0');
    const text = await out.text();
    const lines = text.replace(/^﻿/, '').split('\r\n').filter(Boolean);
    assert.equal(lines[0], 'Date (UTC),Type,Source,Headline,Link,Sentiment,Sentiment set by,Sector,Audience,Matched term');
    assert.equal(lines.length, 3, 'two mentions in the period plus the header');
    assert.ok(text.includes("'=HYPERLINK"), 'a formula is defused with an apostrophe');
    assert.ok(text.includes("'+Sneaky Source"));
    assert.ok(text.includes('"Maybank, ""quoted"" results second line"'), 'commas and quotes are escaped, line breaks flattened');
    assert.ok(!text.includes('palm oil') && !text.includes('last year'));

    const audit = env.sql.prepare("SELECT detail, target FROM audit_log WHERE action = 'coverage.export'").get();
    assert.equal(audit.target, 'Maybank');
    assert.match(audit.detail, /^2 mentions, \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}$/);

    const other = await signUp(env, { orgName: 'Other Agency' });
    const denied = await api(env, 'client-coverage', 'GET', { cookie: other.cookie, qs: `?clientId=${id}&days=30&export=csv` });
    assert.equal(denied.status, 404, 'not another organisation\'s client');
});

// ---- the sentences on the screen ----

const cov = (o = {}) => ({ mentions: 20, netSentiment: 10, tagged: 15, reviewed: 5, sentiment: { Negative: 3 }, previous: { mentions: 20, negative: 3, tagged: 15, netSentiment: 10 }, shareOfVoice: [{ name: 'This client', mentions: 20, isClient: true }], topSources: [{ source: 'The Edge', n: 4 }], ...o });

test('insights: nothing is said when nothing changed; each rule fires on its own threshold and says what the numbers are', () => {
    assert.deepEqual(coverageInsights(cov(), 'Acme'), []);
    const up = coverageInsights(cov({ mentions: 30 }), 'Acme');
    assert.deepEqual(up.map((i) => i.text), ['Coverage is up 50% on the period before (30 mentions, from 20).']);
    assert.equal(coverageInsights(cov({ mentions: 22 }), 'Acme').length, 0, 'a small change is not news');
    assert.match(coverageInsights(cov({ mentions: 8 }), 'Acme')[0].text, /down 60%/);
    assert.match(coverageInsights(cov({ previous: { mentions: 0, negative: 0, tagged: 0, netSentiment: null }, mentions: 5, sentiment: { Negative: 0 } }), 'Acme')[0].text, /none in the one before/);

    const bad = coverageInsights(cov({ sentiment: { Negative: 8 }, netSentiment: -30 }), 'Acme');
    assert.equal(bad[0].tone, 'bad', 'worst news first');
    assert.deepEqual(bad.map((i) => i.text), ['Negative mentions rose from 3 to 8.', 'Net sentiment fell by 40 points (+10 to -30).']);
    assert.deepEqual(coverageInsights(cov({ sentiment: { Negative: 1 }, previous: { mentions: 20, negative: 6, tagged: 15, netSentiment: 10 } }), 'Acme').map((i) => [i.tone, i.text]), [['good', 'Negative mentions fell from 6 to 1.']]);
    assert.equal(coverageInsights(cov({ netSentiment: -30, tagged: 3 }), 'Acme').some((i) => /Net sentiment/.test(i.text)), false, 'too few tagged mentions to say');

    const rivals = coverageInsights(cov({ shareOfVoice: [{ name: 'This client', mentions: 20, isClient: true }, { name: 'CIMB', mentions: 35, isClient: false }] }), 'Acme');
    assert.deepEqual(rivals.map((i) => i.text), ['CIMB was named 35 times, more than Acme (20).']);
    assert.match(coverageInsights(cov({ shareOfVoice: [{ name: 'This client', mentions: 20, isClient: true }, { name: 'CIMB', mentions: 5, isClient: false }] }), 'Acme')[0].text, /more mentions than any competitor/);
    assert.match(coverageInsights(cov({ topSources: [{ source: 'Harian', n: 12 }] }), 'Acme')[0].text, /60% of mentions come from one source, Harian/);
    assert.match(coverageInsights(cov({ reviewed: 0 }), 'Acme')[0].text, /Only 0 of 15 sentiment tags have been checked/);
    assert.match(coverageInsights(cov({ previous: null, truncated: true }), 'Acme')[0].text, /not compared/);
    assert.ok(coverageInsights(cov({ mentions: 40, sentiment: { Negative: 20 }, netSentiment: -60, reviewed: 0, topSources: [{ source: 'S', n: 30 }], shareOfVoice: [{ name: 'This client', mentions: 40, isClient: true }, { name: 'R', mentions: 90, isClient: false }] }), 'Acme').length <= 5, 'capped at five');
});

test('deltas: percent on the period before, "none in the period before" from zero, and points for sentiment only when both periods have enough tagged mentions', () => {
    assert.equal(pctChange(15, 10), 50);
    assert.equal(pctChange(5, 0), null);
    assert.equal(deltaText(15, 10), '▲ 50% on the period before');
    assert.equal(deltaText(5, 10), '▼ 50% on the period before');
    assert.equal(deltaText(10, 10), 'no change on the period before');
    assert.equal(deltaText(4, 0), 'none in the period before');
    assert.equal(deltaText(0, 0), 'no change');
    assert.equal(deltaText(4, null), '');
    assert.equal(pointsText(20, 5, 10, 10), '▲ 15 points on the period before');
    assert.equal(pointsText(-5, 5, 10, 10), '▼ 10 points on the period before');
    assert.equal(pointsText(20, 5, 3, 10), '');
    assert.equal(pointsText(null, 5, 10, 10), '');
});

test('the screen: What changed, deltas on the figures, Export CSV and Export PDF are wired in', () => {
    const tsx = read('../index.tsx');
    for (const t of [/from '\.\/coverage-insights';/, /What changed<\/h3>/, /deltaText\(cov\.mentions, prev\.mentions\)/, /pointsText\(cov\.netSentiment/, /id="cc-export-csv"/, /id="cc-export-pdf"/, /&export=csv/, /X-Rows-Truncated/, /COVERAGE_PERIODS/, /no AI\./]) assert.match(tsx, t);
});
