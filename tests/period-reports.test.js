import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, bizSignUp } from './helpers.js';

const NOW = Math.floor(Date.now() / 1000);
const aiReturning = (reply) => ({ run: async () => reply });
const seedItem = (env) => env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, sector, sentiment, classified) VALUES (?,?,?,?,?,?,?,?,1)').run('i1', 'Bank posts record profit', 'https://x.test/1', 'The Star', NOW - 3600, NOW - 3600, 'Banking & Finance', 'Positive');
const SUMMARY = { summary: 'Coverage was mostly positive, led by a record profit.', action: 'Prepare a short statement.' };

test('daily summary: reads the answer whichever shape the model uses, and says so when it gets nothing', async () => {
    for (const reply of [{ response: JSON.stringify(SUMMARY) }, { response: SUMMARY }, { choices: [{ message: { content: '```json\n' + JSON.stringify(SUMMARY) + '\n```' } }] }, JSON.stringify(SUMMARY)]) {
        const env = makeEnv({ ai: aiReturning(reply) }); const u = await bizSignUp(env, { orgName: 'Alpha Comms' }); seedItem(env);
        const r = await api(env, 'ai-summary', 'GET', { cookie: u.cookie });
        assert.equal(r.status, 200, JSON.stringify(reply).slice(0, 60));
        assert.match(r.body.summary, /mostly positive/); assert.equal(r.body.action, 'Prepare a short statement.'); assert.equal(r.body.grounded, 1);
    }
    const env = makeEnv({ ai: aiReturning({ choices: [{ message: { content: null, reasoning: 'thinking' } }] }) }); const u = await bizSignUp(env, { orgName: 'Beta Comms' }); seedItem(env);
    const r = await api(env, 'ai-summary', 'GET', { cookie: u.cookie });
    assert.notEqual(r.status, 200); assert.ok(r.body.error);
});

test('period summary: written from the report\'s own numbers and headlines; no headlines, a bad body or an AI failure never gives a made-up summary', async () => {
    const env = makeEnv({ ai: aiReturning({ response: JSON.stringify(SUMMARY) }) }); const u = await bizSignUp(env, { orgName: 'Alpha Comms' });
    const body = { client: 'Maybank', period: 'Last 7 days', mentions: 12, net: 25, mix: { Positive: 6, Neutral: 4, Negative: 2 }, sources: ['The Star'], headlines: [{ title: 'Bank posts record profit', source: 'The Star', sentiment: 'Positive' }], insights: ['Mentions are up 20%.'] };
    const ok = await api(env, 'period-summary', 'POST', { cookie: u.cookie, body });
    assert.equal(ok.status, 200); assert.match(ok.body.summary, /mostly positive/);
    assert.equal((await api(env, 'period-summary', 'POST', { cookie: u.cookie, body: { ...body, headlines: [] } })).status, 400);
    const down = makeEnv({ ai: { run: async () => { throw new Error('boom'); } } }); const d = await bizSignUp(down, { orgName: 'Gamma Comms' });
    const bad = await api(down, 'period-summary', 'POST', { cookie: d.cookie, body });
    assert.equal(bad.status, 502); assert.ok(!bad.body.summary);
    assert.equal((await api(env, 'period-summary', 'POST', { cookie: '', body })).status, 401);
});

test('screens: Weekly and Monthly report buttons on Client Coverage, a titled PDF with the written summary, and an Export PDF on every results screen', () => {
    const ui = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    for (const s of ['id="cc-weekly"', 'id="cc-monthly"', "'Weekly Report'", "'Monthly Report'", '/api/period-summary', 'autoCoveragePdf']) assert.ok(ui.includes(s), s);
    const line = ui.split(/\r?\n/).find((l) => l.includes('PDF_VIEWS = ['));
    for (const v of ['signal-feed-view', 'signal-clippings-view', 'signal-audio-view', 'client-portfolio-view', 'veritas-cases-view', 'aegis-3r-view', 'measure-indicators-view']) assert.ok(line.includes("'" + v + "'"), v);
    const pdf = fs.readFileSync(new URL('../report-briefing.ts', import.meta.url), 'utf8');
    assert.ok(pdf.includes('Summary of the period (AI estimate)') && pdf.includes('m.title ||'));
});
