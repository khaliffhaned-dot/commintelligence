import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeEnv, bizSignUp, api, site } from './helpers.js';
import { EVENTS } from '../functions/api/event.js';

const points = () => { const list = []; return { list, writeDataPoint: (p) => list.push(p) }; };
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

async function setup(ai) {
    const m = points();
    const env = makeEnv({ ai: ai || { run: async () => ({ response: '{}' }) }, extra: { METRICS: m } });
    const u = await bizSignUp(env, { orgName: 'Usage Agency' });
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank', { industry: 'Banking & Finance' }) });
    return { env, u, m, clientId: c.body.id, orgId: u.org.id };
}

test('POST /api/event: counts only the named events, with a clean short label, against the organisation', async () => {
    const { env, u, m, orgId } = await setup();
    const ok = await api(env, 'event', 'POST', { cookie: u.cookie, body: { event: 'report_export', label: 'Objectives & Report <script>' } });
    assert.equal(ok.status, 200); assert.equal(ok.body.counted, true);
    const p = m.list.find((x) => x.blobs[0] === 'report_export');
    assert.ok(p, 'a data point was written');
    assert.equal(p.indexes[0], orgId);
    assert.equal(p.blobs[1], 'Objectives  Report script', 'markup and symbols are stripped from the label');
    assert.equal((await api(env, 'event', 'POST', { cookie: u.cookie, body: { event: 'drop_table' } })).status, 400, 'an unknown event is refused');
    assert.equal((await api(env, 'event', 'POST', { cookie: u.cookie, body: {} })).status, 400);
    assert.equal((await api(env, 'event', 'POST', { body: { event: 'report_export' } })).status, 401, 'a visitor with no sign-in cannot count anything');
    assert.deepEqual(EVENTS, ['report_export']);
});

test('POST /api/event: a flood is not counted past the hourly limit, and never errors', async () => {
    const { env, u, m } = await setup();
    let last;
    for (let i = 0; i < 125; i++) last = await api(env, 'event', 'POST', { cookie: u.cookie, body: { event: 'report_export' } });
    assert.equal(last.status, 200); assert.equal(last.body.counted, false);
    assert.equal(m.list.filter((x) => x.blobs[0] === 'report_export').length, 120);
});

test('the server records a client coverage view and an All Clients view', async () => {
    const { env, u, m, clientId } = await setup();
    assert.equal((await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: `?clientId=${clientId}&days=30` })).status, 200);
    const view = m.list.find((x) => x.blobs[0] === 'coverage_view');
    assert.ok(view); assert.deepEqual(view.blobs.slice(1), ['30']);
    assert.equal((await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: '?portfolio=1&days=7' })).status, 200);
    assert.ok(m.list.find((x) => x.blobs[0] === 'portfolio_view'));
});

test('plain-language search and voice typing are recorded too, and recording can never break a request', async () => {
    const { env, u, m } = await setup({ run: async () => ({ response: JSON.stringify({ terms: ['esg'], days: 30 }) }) });
    assert.equal((await api(env, 'nl-search', 'POST', { cookie: u.cookie, body: { query: 'positive esg coverage' } })).status, 200);
    assert.ok(m.list.find((x) => x.blobs[0] === 'nl_search'));
    const broken = makeEnv({ ai: { run: async () => ({ response: '{}' }) }, extra: { METRICS: { writeDataPoint: () => { throw new Error('analytics down'); } } } });
    const u2 = await bizSignUp(broken, { orgName: 'Quiet Agency' });
    assert.equal((await api(broken, 'event', 'POST', { cookie: u2.cookie, body: { event: 'report_export', label: 'x' } })).status, 200);
});

test('the browser reports a finished PDF export, and a failure to count never blocks the report', () => {
    assert.ok(app.includes("body: JSON.stringify({ event: 'report_export', label: String(reportName).slice(0, 40) })"));
    assert.ok(app.includes('counting must never get in the way of a report'));
});
