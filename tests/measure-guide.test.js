import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
import { api, makeEnv, bizSignUp } from './helpers.js';
import { METRICS } from '../functions/_lib/intel.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const G = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../measure-guide.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('templates: four one-click objectives that use real metrics, sensible goals and a 30-day window', () => {
    assert.deepEqual(G.OBJECTIVE_TEMPLATES.map((t) => t.id), ['seen', 'liked', 'lead', 'safe']);
    for (const t of G.OBJECTIVE_TEMPLATES) {
        assert.ok(Object.keys(METRICS).includes(t.metric), t.id + ' uses a metric the server knows');
        assert.ok(['atleast', 'atmost'].includes(t.comparator));
        assert.ok(t.target > 0 && t.name.length <= 120 && t.days === 30);
    }
    assert.equal(G.OBJECTIVE_TEMPLATES.find((t) => t.id === 'safe').comparator, 'atmost', 'less negative is the goal');
});

test('checklist: five steps in order, what is done is ticked, and the next one is named', () => {
    const none = G.measureSteps({ needsWatchlist: true, objectives: 0, articles: 0 });
    assert.deepEqual(none.map((s) => [s.id, s.done]), [['watchlist', false], ['objective', false], ['coverage', false], ['review', false], ['snapshot', false]]);
    assert.equal(G.nextStep(none).id, 'watchlist');
    const some = G.measureSteps({ objectives: 2, articles: 40, reviewed: 0, snapshots: 0 });
    assert.deepEqual(G.progress(some), { done: 3, total: 5 });
    assert.equal(G.nextStep(some).id, 'review');
    assert.equal(G.nextStep(G.measureSteps({ objectives: 1, articles: 1, reviewed: 1, snapshots: 1 })), null);
    assert.equal(G.shortFingerprint('a'.repeat(64)), 'aaaaaaaaaaaa');
    assert.equal(G.shortFingerprint(null), '');
});

const bucket = () => { const m = new Map(); return { m, put: async (k, v) => { m.set(k, Buffer.from(v)); }, get: async (k) => (m.has(k) ? { body: m.get(k) } : null), list: async ({ prefix }) => ({ objects: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, uploaded: new Date().toISOString(), size: m.get(key).length, customMetadata: {} })) }) }; };

test('snapshot approval: only an owner, only your own snapshots, the first approval stands, and it records who, when and a SHA-256 of the file', async () => {
    const env = makeEnv({ extra: { REPORTS: bucket() } });
    const u = await bizSignUp(env, { orgName: 'Agency' });
    const o = await bizSignUp(env, { orgName: 'Other' });
    const key = `${u.org.id}/2026-11-20.json`;
    env.REPORTS.m.set(key, Buffer.from('{"report":1}'));
    const before = await api(env, 'snapshots', 'GET', { cookie: u.cookie });
    assert.equal(before.body.snapshots[0].approval, null);
    assert.equal((await api(env, 'snapshots', 'PATCH', { cookie: o.cookie, qs: '?key=' + encodeURIComponent(key) })).status, 404, 'another organisation cannot approve it');
    assert.equal((await api(env, 'snapshots', 'PATCH', { cookie: u.cookie, qs: '?key=' + encodeURIComponent(`${u.org.id}/missing.json`) })).status, 404);
    const r = await api(env, 'snapshots', 'PATCH', { cookie: u.cookie, qs: '?key=' + encodeURIComponent(key) });
    assert.equal(r.status, 200);
    assert.match(r.body.approval.fingerprint, /^[0-9a-f]{64}$/);
    assert.equal(r.body.approval.fingerprint, (await import('node:crypto')).createHash('sha256').update('{"report":1}').digest('hex'));
    assert.equal(r.body.unchangedSinceApproval, true);
    env.REPORTS.m.set(key, Buffer.from('{"report":2}')); // the file is altered afterwards
    const again = await api(env, 'snapshots', 'PATCH', { cookie: u.cookie, qs: '?key=' + encodeURIComponent(key) });
    assert.equal(again.body.approval.fingerprint, r.body.approval.fingerprint, 'the first approval stands');
    assert.equal(again.body.unchangedSinceApproval, false, 'and the change is visible');
    const list = await api(env, 'snapshots', 'GET', { cookie: u.cookie });
    assert.deepEqual([typeof list.body.snapshots[0].approval.by, typeof list.body.snapshots[0].approval.at], ['string', 'number']);
    assert.equal((await api(env, 'snapshots', 'GET', { cookie: o.cookie })).body.snapshots.length, 0);
});

test('the screen: a checklist with a next step, one-click templates, optional fields tucked away, and snapshot approval for owners', () => {
    const tsx = read('../index.tsx'), css = read('../index.css');
    for (const t of [/from '\.\/measure-guide';/, /Your measurement checklist/, /data-ms-go=/, /Start from one of these/, /data-template=/, /id="obj-more"/, /class="form-control ms-more"><label for="obj-days"/, /class="form-control ms-more"><label for="obj-sector"/, /class="form-control ms-more"><label for="obj-audience"/, /data-approve=/, /method: 'PATCH'/, /Approved by/, /Fingerprint \(SHA-256\)/, /authState\.role === 'owner' \? ` <button type="button" class="link-button" data-approve/]) assert.match(tsx, t);
    assert.match(css, /\.obj-grid:not\(\.show-more\) \.ms-more \{ display: none; \}/);
});
