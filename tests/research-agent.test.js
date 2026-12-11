import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, bizSignUp } from './helpers.js';
import { checkReport, rank, research, searchArchive } from '../functions/_lib/research.js';

const NOW = Math.floor(Date.now() / 1000);
const add = (env, id, title, source, ageDays = 2, sentiment = 'Negative') =>
    env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, sentiment, classified) VALUES (?,?,?,?,?,?,?,1)').run(id, title, `https://news.test/${id}`, source, NOW - ageDays * 86400, NOW, sentiment);

// A scripted model: first call plans, second names gaps, third writes the report. It cites a source that does not exist on purpose.
const script = (report) => { const replies = [{ subQuestions: ['What happened?'], queries: ['maybank outage', 'maybank app'] }, { gaps: ['No regulator view'], queries: ['bank negara maybank'] }, report]; let i = 0; return async () => ({ choices: [{ message: { content: JSON.stringify(replies[Math.min(i++, 2)]) } }] }); };

test('the archive is searched by words, one source per link, newest and most-found first', async () => {
    const env = makeEnv({});
    add(env, 'a', 'Maybank app outage hits customers', 'The Star'); add(env, 'b', 'Maybank restores app after outage', 'Bernama', 1); add(env, 'c', 'Petronas profit rises', 'The Edge');
    const rows = await searchArchive(env, 'maybank outage', NOW - 30 * 86400);
    assert.deepEqual(rows.map((r) => r.title).sort(), ['Maybank app outage hits customers', 'Maybank restores app after outage']);
    const ranked = rank([...rows, ...rows, { title: 'Live item', url: 'https://l.test/1', source: 'x.com', publishedAt: NOW, via: 'live', kind: 'news' }]);
    assert.equal(ranked[0].hits, 2); assert.deepEqual(ranked.map((s) => s.n), [1, 2, 3]); assert.equal(ranked.at(-1).via, 'live');
});

test('a report keeps only what its sources support: bad citations are removed, unsupported findings are dropped, confidence follows the number of outlets', () => {
    const sources = [{ n: 1, source: 'The Star' }, { n: 2, source: 'Bernama' }, { n: 3, source: 'The Star' }];
    const { report, cited } = checkReport({
        headline: 'An outage [1] and a fine [9].', summary: 'Two outlets [1][2] report it.',
        findings: [{ point: 'Outage lasted hours', evidence: [1, 2], confidence: 'High' }, { point: 'Same outlet twice', evidence: [1, 3], confidence: 'High' }, { point: 'Made up', evidence: [7], confidence: 'High' }, { point: '', evidence: [1] }],
        timeline: [{ date: '2026-12-02', event: 'Outage begins', evidence: [1] }, { date: 'soon', event: 'bad date', evidence: [1] }, { date: '2026-12-01', event: 'Earlier', evidence: [2] }],
        confidence: 'Certain', nextSteps: ['Check with Maybank'],
    }, sources);
    assert.equal(report.headline, 'An outage [1] and a fine .');
    assert.deepEqual(report.findings.map((f) => [f.point, f.confidence, f.outlets]), [['Outage lasted hours', 'Medium', 2], ['Same outlet twice', 'Low', 1]]);
    assert.equal(report.unsupportedDropped, 2);
    assert.deepEqual(report.timeline.map((t) => t.date), ['2026-12-01', '2026-12-02']);
    assert.equal(report.confidence, 'Low', 'an unknown level never becomes High');
    assert.deepEqual(cited.map((s) => s.n), [1, 2, 3]);
});

test('research plans, searches, looks for gaps, searches again and returns a checked report with its trail', async () => {
    const env = makeEnv({});
    add(env, 'a', 'Maybank app outage hits customers', 'The Star'); add(env, 'b', 'Maybank restores app after outage', 'Bernama', 1); add(env, 'd', 'Bank Negara asks Maybank for outage report', 'The Edge', 1);
    const out = await research({ env, orgId: 'o', question: 'What happened with the Maybank app outage?', days: 30, live: false, deps: { call: script({ headline: 'Maybank app went down [1] and the regulator asked questions [3].', summary: 'Reported by [1][2][3].', findings: [{ point: 'Bank Negara asked for a report', evidence: [3], confidence: 'High' }], confidence: 'Medium', limitations: 'Headlines only.' }) } });
    assert.equal(out.coverage.rounds, 2); assert.deepEqual(out.trail.map((t) => t.round), [1, 1, 2]);
    assert.ok(out.considered >= 3); assert.equal(out.report.findings.length, 1);
    assert.equal(out.report.findings[0].confidence, 'Low', 'one outlet is not High');
    assert.ok(out.sources.every((s) => out.report.headline.includes(`[${s.n}]`) || out.report.summary.includes(`[${s.n}]`) || out.report.findings.some((f) => f.evidence.includes(s.n))));
    assert.deepEqual(out.gaps, ['No regulator view']);
});

test('nothing found means no model-written report at all', async () => {
    const env = makeEnv({}); let calls = 0;
    const out = await research({ env, orgId: 'o', question: 'Anything about zzzqqq?', live: false, deps: { call: async () => { calls++; return { response: '{"queries":["zzzqqq"]}' }; } } });
    assert.equal(out.empty, true); assert.equal(out.report, undefined); assert.equal(calls, 1, 'only the planning call was made');
});

test('POST /api/research validates, and returns the report for a signed-in user', async () => {
    const env = makeEnv({ ai: { run: async () => ({ response: '{}' }) } });
    const u = await bizSignUp(env, { orgName: 'Research Co' });
    assert.equal((await api(env, 'research', 'POST', { cookie: u.cookie, body: { question: 'hi' } })).status, 400);
    assert.equal((await api(env, 'research', 'POST', { cookie: u.cookie, body: { question: 'x'.repeat(700) } })).status, 400);
    const r = await api(env, 'research', 'POST', { cookie: u.cookie, body: { question: 'What is being said about Zzzqqq lately?', live: false } });
    assert.equal(r.status, 200); assert.equal(r.body.empty, true);
});

