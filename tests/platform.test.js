import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, makeEnv, signUp, bizSignUp, site, load } from './helpers.js';
import { sha256 } from '../functions/_lib/intel.js';
import { buildRouteMap, auditExemptList, routes } from '../scripts/route-map.mjs';

const NOW = () => Math.floor(Date.now() / 1000);
const audits = (env, orgId) => env.sql.prepare('SELECT action, target, detail FROM audit_log WHERE org_id = ? ORDER BY created_at, rowid').all(orgId);

async function addMember(env, org, role = 'member') {
    const id = crypto.randomUUID();
    const token = 'tok-' + id;
    env.sql.prepare('INSERT INTO users (id, email, name, password_hash, salt, created_at, email_verified_at) VALUES (?,?,?,?,?,?,?)').run(id, `p-${id.slice(0, 6)}@example.com`, 'Person', 'ab'.repeat(32), '00'.repeat(16), NOW(), NOW());
    env.sql.prepare('INSERT INTO memberships (user_id, org_id, role) VALUES (?,?,?)').run(id, org.id, role);
    env.sql.prepare('INSERT INTO sessions (token_hash, user_id, org_id, created_at, expires_at, last_used_at) VALUES (?,?,?,?,?,?)').run(await sha256(token), id, org.id, NOW(), NOW() + 99999, NOW());
    return { id, cookie: 'session=' + token };
}

// ------------------------------------------------------------------ platform layer
test('platform: every API response carries a request id, including errors and refusals', async () => {
    const env = makeEnv();
    const mw = await load('functions/api/_middleware.js');
    const call = (next, init = {}) => mw.onRequest({ request: new Request('https://x.example/api/plan', { method: 'GET', ...init }), env, data: {}, next });
    const ok = await call(async () => new Response('{}', { headers: { 'Content-Type': 'application/json' } }), {});
    assert.equal(ok.status, 401, 'no session');
    assert.match(ok.headers.get('X-Request-Id'), /^[0-9a-f-]{36}$/);
    const health = await call(async () => new Response('{}'), {});
    assert.ok(health.headers.get('X-Request-Id'));
    const csrf = await mw.onRequest({ request: new Request('https://x.example/api/clients', { method: 'POST' }), env, data: {}, next: async () => new Response('{}') });
    assert.equal(csrf.status, 403);
    assert.ok(csrf.headers.get('X-Request-Id'));
    const ids = new Set();
    for (let i = 0; i < 5; i++) ids.add((await call(async () => new Response('{}'))).headers.get('X-Request-Id'));
    assert.equal(ids.size, 5, 'each request has its own id');
});

test('platform: an unexpected error becomes a JSON 500 that quotes the request id and leaks nothing', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Boom Agency' });
    const mw = await load('functions/api/_middleware.js');
    const logged = [];
    const realErr = console.error;
    console.error = (...a) => logged.push(a.join(' '));
    try {
        const res = await mw.onRequest({
            request: new Request('https://x.example/api/plan', { headers: { Cookie: u.cookie } }), env, data: {},
            next: async () => { throw new Error('secret database detail: password=hunter2'); },
        });
        assert.equal(res.status, 500);
        assert.match(res.headers.get('Content-Type'), /json/);
        const body = await res.json();
        assert.equal(body.code, 'server_error');
        assert.equal(body.requestId, res.headers.get('X-Request-Id'));
        assert.ok(!JSON.stringify(body).includes('hunter2'), 'internal details never reach the customer');
        assert.ok(logged.some((l) => l.includes(body.requestId) && l.includes('hunter2')), 'but they are in the server log under the same id');
    } finally { console.error = realErr; }
});

test('platform: state-changing requests are rate-limited per organisation; reads and other organisations are not affected', async () => {
    const env = makeEnv();
    const a = await bizSignUp(env, { orgName: 'Busy Agency' });
    const b = await bizSignUp(env, { orgName: 'Quiet Agency' });
    const now = NOW();
    const ins = env.sql.prepare('INSERT INTO auth_attempts (key, ts) VALUES (?, ?)');
    for (let i = 0; i < 600; i++) ins.run(`w:${a.org.id}`, now);
    const blocked = await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Too Fast') });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, 'rate_limited');
    assert.equal((await api(env, 'clients', 'GET', { cookie: a.cookie })).status, 200, 'reading still works');
    assert.equal((await api(env, 'clients', 'POST', { cookie: b.cookie, body: site('Fine') })).status, 200, 'another organisation is unaffected');
    env.sql.prepare('DELETE FROM auth_attempts WHERE key = ?').run(`w:${a.org.id}`);
    assert.equal((await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Fine Now') })).status, 200, 'and it recovers');
});

test('platform: an oversized request is refused before it is read', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Big Agency' });
    const mw = await load('functions/api/_middleware.js');
    let reached = false;
    const res = await mw.onRequest({
        request: new Request('https://x.example/api/clients', { method: 'POST', headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'Content-Length': String(9 * 1024 * 1024) }, body: '{}' }),
        env, data: {}, next: async () => { reached = true; return new Response('{}'); },
    });
    assert.equal(res.status, 413);
    assert.equal(reached, false);
});

test('platform: every successful change is audited automatically, with the request id, and specific entries are not duplicated', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Audit Everything' });
    const client = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Audited Client') })).body.id;

    const ind = await api(env, 'indicators', 'POST', { cookie: u.cookie, body: { name: 'Leads', stage: 'outcome', clientId: client } });
    assert.equal(ind.status, 200);
    const val = await api(env, 'indicator-values', 'POST', { cookie: u.cookie, body: { indicatorId: ind.body.id, value: 5, date: new Date().toISOString().slice(0, 10) } });
    assert.equal(val.status, 200);
    const pitch = await api(env, 'pitches', 'POST', { cookie: u.cookie, body: { subject: 'Hello', status: 'Sent' } });
    assert.equal(pitch.status, 200);
    assert.equal((await api(env, 'pitches', 'DELETE', { cookie: u.cookie, qs: '?id=' + pitch.body.id })).status, 200);
    assert.equal((await api(env, 'indicators', 'DELETE', { cookie: u.cookie, qs: '?id=' + ind.body.id })).status, 200);

    const log = audits(env, u.org.id);
    const actions = log.map((a) => a.action);
    for (const expected of ['indicators.create', 'indicator-values.record', 'pitches.create', 'pitches.delete', 'indicators.delete']) assert.ok(actions.includes(expected), `missing ${expected} in ${actions.join(', ')}`);
    assert.equal(actions.filter((a) => a === 'client.create').length, 1, 'the clients route keeps its own specific entry');
    assert.ok(!actions.includes('clients.create'), 'and gets no duplicate generic one');
    assert.match(log.find((a) => a.action === 'pitches.create').detail, /^req [0-9a-f-]{36}$/, 'the request id is recorded');
    assert.ok(!JSON.stringify(log).includes('Hello'), 'content is never copied into the log');

    // Failed changes are not audited as changes.
    const before = audits(env, u.org.id).length;
    assert.equal((await api(env, 'pitches', 'POST', { cookie: u.cookie, body: {} })).status >= 400, true);
    assert.equal(audits(env, u.org.id).length, before);
});

// ------------------------------------------------------------------ governance
test('governance: the audit exemption list is exactly the reviewed one (adding to it needs a deliberate change here)', () => {
    assert.deepEqual(auditExemptList().sort(), ['/api/ai', '/api/claim', '/api/client-coverage', '/api/client-detect', '/api/detect', '/api/org-data', '/api/contact-finder', '/api/assistant'].sort()); // contact-finder and assistant: reads that change nothing
});

test('governance: every state-changing route is covered by the viewer rule, and anything a viewer can write is on a short reviewed list', () => {
    const viewerCan = routes().filter((r) => r.area === 'session' && r.viewerWrites.startsWith('yes')).map((r) => r.url).sort();
    assert.deepEqual(viewerCan, ['/api/assistant', '/api/mfa', '/api/sessions']); // assistant: a question sent by POST, reads only
});

test('governance: docs/API.md is up to date with the code', () => {
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'API.md');
    assert.equal(fs.readFileSync(dir, 'utf8').replace(/\r\n/g, '\n'), buildRouteMap(), 'run: npm run docs:api');
});

// ------------------------------------------------------------------ team roles and organisation settings
test('team: owners change roles; the last owner is protected; the change takes effect at once and is audited', async () => {
    const env = makeEnv();
    const owner = await bizSignUp(env, { orgName: 'Roles Agency' });
    const second = await addMember(env, owner.org, 'member');
    const patch = (who, body) => api(env, 'team', 'PATCH', { cookie: who.cookie, body });
    const ownerId = env.sql.prepare('SELECT id FROM users WHERE email = ?').get(owner.email).id;

    assert.equal((await patch(second, { userId: ownerId, role: 'viewer' })).status, 403, 'members cannot change roles');
    assert.equal((await patch(owner, { userId: second.id, role: 'admin' })).status, 400, 'unknown role');
    assert.equal((await patch(owner, { userId: 'nobody', role: 'viewer' })).status, 404);
    assert.equal((await patch(owner, { userId: ownerId, role: 'member' })).status, 400, 'the only owner cannot demote themselves');

    assert.equal((await api(env, 'clients', 'POST', { cookie: second.cookie, body: site('By Member') })).status, 200, 'a member can add clients');
    assert.equal((await patch(owner, { userId: second.id, role: 'viewer' })).status, 200);
    const asViewer = await api(env, 'clients', 'POST', { cookie: second.cookie, body: site('Now Blocked') });
    assert.equal(asViewer.status, 403, 'demotion applies to the very next request, with the same session');
    assert.equal(asViewer.body.code, 'read_only');

    assert.equal((await patch(owner, { userId: second.id, role: 'owner' })).status, 200);
    assert.equal((await patch(owner, { userId: ownerId, role: 'member' })).status, 200, 'with a second owner, the first can step down');
    assert.equal((await api(env, 'team', 'GET', { cookie: owner.cookie })).body.canManage, false);
    const roleLog = audits(env, owner.org.id).filter((a) => a.action === 'team.role');
    assert.deepEqual(roleLog.map((a) => a.detail), ['member -> viewer', 'viewer -> owner', 'owner -> member']);
    assert.equal(audits(env, owner.org.id).filter((a) => a.action === 'team.update').length, 0, 'no duplicate generic entries');
});

test('team: removing a person also removes their per-client access', async () => {
    const env = makeEnv();
    const owner = await bizSignUp(env, { orgName: 'Cleanup Agency' });
    const member = await addMember(env, owner.org, 'member');
    const client = (await api(env, 'clients', 'POST', { cookie: owner.cookie, body: site('Secretive') })).body.id;
    await api(env, 'clients', 'PATCH', { cookie: owner.cookie, qs: '?id=' + client, body: { restricted: true, accessUserIds: [member.id] } });
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM client_access').get().n, 1);
    assert.equal((await api(env, 'team', 'DELETE', { cookie: owner.cookie, qs: '?userId=' + member.id })).status, 200);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM client_access').get().n, 0);
});

test('organisation: owners can rename it; others cannot; the name is validated and the change is audited', async () => {
    const env = makeEnv();
    const owner = await bizSignUp(env, { orgName: 'Old Name Agency' });
    const member = await addMember(env, owner.org, 'member');
    assert.equal((await api(env, 'org', 'GET', { cookie: member.cookie })).body.name, 'Old Name Agency');
    assert.equal((await api(env, 'org', 'PATCH', { cookie: member.cookie, body: { name: 'Hijacked' } })).status, 403);
    for (const bad of ['', ' ', 'x', 'y'.repeat(81)]) assert.equal((await api(env, 'org', 'PATCH', { cookie: owner.cookie, body: { name: bad } })).status, 400, JSON.stringify(bad));
    const ok = await api(env, 'org', 'PATCH', { cookie: owner.cookie, body: { name: '  New   Name  Agency ' } });
    assert.equal(ok.body.name, 'New Name Agency', 'whitespace is tidied');
    assert.equal((await api(env, 'org', 'GET', { cookie: owner.cookie })).body.name, 'New Name Agency');
    assert.match(audits(env, owner.org.id).find((a) => a.action === 'org.rename').detail, /Old Name Agency.*New Name Agency/);
});

// ------------------------------------------------------------------ measure
test('objectives: owners can edit; the same rules as creating apply; other organisations and hidden clients are refused', async () => {
    const env = makeEnv();
    const owner = await bizSignUp(env, { orgName: 'Measure Agency' });
    const other = await bizSignUp(env, { orgName: 'Other Measure' });
    const member = await addMember(env, owner.org, 'member');
    const created = await api(env, 'objectives', 'POST', { cookie: owner.cookie, body: { name: 'Volume goal', metric: 'volume', comparator: 'atleast', target: 10, days: 30 } });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const id = created.body.id;
    const patch = (who, body) => api(env, 'objectives', 'PATCH', { cookie: who.cookie, qs: '?id=' + id, body });

    assert.equal((await patch(member, { target: 5 })).status, 403, 'owner only');
    assert.equal((await patch(other, { target: 5 })).status, 404, 'not across organisations');
    assert.equal((await patch(owner, { target: 'lots' })).status, 400);
    assert.equal((await patch(owner, { days: 36501 })).status, 400);
    assert.equal((await patch(owner, { comparator: 'around' })).status, 400);
    assert.equal((await patch(owner, { name: '   ' })).status, 400);
    assert.equal((await patch(owner, { name: 'Renamed goal', target: 25, days: 60 })).status, 200);
    const row = (await api(env, 'objectives', 'GET', { cookie: owner.cookie })).body.objectives.find((o) => o.id === id);
    assert.deepEqual([row.name, row.target, row.days, row.metric], ['Renamed goal', 25, 60, 'volume'], 'only the sent fields changed');
    assert.ok(audits(env, owner.org.id).some((a) => a.action === 'objectives.update'));
});
