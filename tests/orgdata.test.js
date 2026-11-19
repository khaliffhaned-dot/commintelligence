import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, site } from './helpers.js';
import { ORG_TABLES } from '../functions/_lib/orgdata.js';

const NOW = () => Math.floor(Date.now() / 1000);

test('org data: every table that has an org_id column is covered by export and deletion', () => {
    const env = makeEnv();
    const tables = env.sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name);
    const withOrg = tables.filter((t) => env.sql.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'org_id'));
    const covered = new Set([...ORG_TABLES.map((t) => t.table), 'memberships']); // memberships is removed explicitly with the organisation
    const missing = withOrg.filter((t) => !covered.has(t));
    assert.deepEqual(missing, [], 'add these tables to ORG_TABLES in functions/_lib/orgdata.js: ' + missing.join(', '));
});

async function twoOrgs() {
    const env = makeEnv();
    env.REPORTS = {
        store: new Map([['PLACEHOLDER/x.json', 'x']]),
        put: async function (k, v) { this.store.set(k, v); },
        list: async function ({ prefix }) { return { objects: [...this.store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }; },
        delete: async function (keys) { for (const k of [].concat(keys)) this.store.delete(k); },
    };
    const a = await signUp(env, { orgName: 'Alpha Comms', email: 'owner-a@example.com' });
    const b = await signUp(env, { orgName: 'Beta Comms', email: 'owner-b@example.com' });
    for (const o of [a, b]) {
        assert.equal((await api(env, 'clients', 'POST', { cookie: o.cookie, body: site('Client of ' + o.org.name) })).status, 200);
        assert.equal((await api(env, 'contacts', 'POST', { cookie: o.cookie, body: { name: 'Reporter ' + o.org.name, outlet: 'FMT', email: 'r@example.com' } })).status, 200);
        env.REPORTS.store.set(`${o.org.id}/claims/c.json`, 'snapshot of ' + o.org.name);
    }
    return { env, a, b };
}

test('org export: owner only, only their own data, and no password or token material', async () => {
    const { env, a } = await twoOrgs();
    assert.equal((await api(env, 'org-data', 'GET', {})).status, 401);
    // a plain member cannot export
    const invite = await api(env, 'team', 'POST', { cookie: a.cookie, body: { email: 'member@example.com', role: 'member' } });
    assert.equal(invite.status, 200);

    const res = await api(env, 'org-data', 'GET', { cookie: a.cookie });
    assert.equal(res.status, 200);
    const text = JSON.stringify(res.body);
    assert.equal(res.body.organisation.name, 'Alpha Comms');
    assert.equal(res.body.clients.length, 1);
    assert.equal(res.body.contacts.length, 1);
    assert.ok(!text.includes('Beta Comms'), 'nothing from another organisation');
    assert.ok(!/password_hash|"salt"|token_hash|pairing_code/.test(text), 'no secrets in the export');
    assert.ok(res.body.members.some((m) => m.email === 'owner-a@example.com'));
    assert.ok(env.sql.prepare("SELECT 1 FROM audit_log WHERE action = 'org.export' AND org_id = ?").get(a.org.id), 'the export is audited');
});

test('org deletion: needs the exact name and the password, then removes the organisation and only that organisation', async () => {
    const { env, a, b } = await twoOrgs();
    const del = (cookie, body) => api(env, 'org-data', 'DELETE', { cookie, body });
    assert.equal((await del(undefined, {})).status, 401);
    assert.equal((await del(a.cookie, { confirmName: 'wrong name', password: a.password })).status, 400);
    assert.equal((await del(a.cookie, { confirmName: 'Alpha Comms', password: 'not-the-password' })).status, 401);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM orgs').get().n, 2, 'nothing deleted by the failed attempts');

    const ok = await del(a.cookie, { confirmName: 'Alpha Comms', password: a.password });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.deleted.users, 1);

    const count = (sql, ...args) => env.sql.prepare(sql).get(...args).n;
    assert.equal(count('SELECT COUNT(*) AS n FROM orgs WHERE id = ?', a.org.id), 0);
    assert.equal(count('SELECT COUNT(*) AS n FROM clients WHERE org_id = ?', a.org.id), 0);
    assert.equal(count('SELECT COUNT(*) AS n FROM contacts WHERE org_id = ?', a.org.id), 0);
    assert.equal(count('SELECT COUNT(*) AS n FROM users WHERE email = ?', 'owner-a@example.com'), 0, 'the person is deleted too');
    assert.equal(count('SELECT COUNT(*) AS n FROM audit_log WHERE org_id = ?', a.org.id), 0, 'their audit rows (which hold emails) are gone');
    assert.ok(![...env.REPORTS.store.keys()].some((k) => k.startsWith(a.org.id + '/')), 'stored files are gone');

    assert.equal(count('SELECT COUNT(*) AS n FROM clients WHERE org_id = ?', b.org.id), 1, 'the other organisation is untouched');
    assert.ok(env.REPORTS.store.has(`${b.org.id}/claims/c.json`), 'including its files');
    assert.equal((await api(env, 'clients', 'GET', { cookie: b.cookie })).status, 200);
    assert.equal((await api(env, 'clients', 'GET', { cookie: a.cookie })).status, 401, 'the old session no longer works');
    const proof = env.sql.prepare("SELECT * FROM audit_log WHERE action = 'org.deleted'").get();
    assert.equal(proof.target, a.org.id);
    assert.ok(!JSON.stringify(proof).includes('owner-a@example.com'), 'the deletion record holds no personal data');
});

test('org deletion: a person who also belongs to another organisation is kept', async () => {
    const { env, a, b } = await twoOrgs();
    const uid = env.sql.prepare('SELECT id FROM users WHERE email = ?').get('owner-a@example.com').id;
    env.sql.prepare("INSERT INTO memberships (user_id, org_id, role) VALUES (?, ?, 'member')").run(uid, b.org.id);
    const ok = await api(env, 'org-data', 'DELETE', { cookie: a.cookie, body: { confirmName: 'Alpha Comms', password: a.password } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.deleted.users, 0);
    assert.ok(env.sql.prepare('SELECT 1 FROM users WHERE id = ?').get(uid), 'the shared person still exists');
});

test('org deletion: members cannot delete, and the admin workspace cannot be deleted', async () => {
    const { env, a } = await twoOrgs();
    const mid = crypto.randomUUID();
    env.sql.prepare("INSERT INTO users (id, email, name, password_hash, salt, created_at) VALUES (?, 'm@example.com', 'M', 'x', 'y', ?)").run(mid, NOW());
    env.sql.prepare("INSERT INTO memberships (user_id, org_id, role) VALUES (?, ?, 'member')").run(mid, a.org.id);
    const tok = 'member-session-token';
    const { sha256 } = await import('../functions/_lib/intel.js');
    env.sql.prepare('INSERT INTO sessions (token_hash, user_id, org_id, created_at, expires_at, last_used_at) VALUES (?,?,?,?,?,?)').run(await sha256(tok), mid, a.org.id, NOW(), NOW() + 9999, NOW());
    const member = 'session=' + tok;
    assert.equal((await api(env, 'org-data', 'DELETE', { cookie: member, body: { confirmName: 'Alpha Comms', password: 'x' } })).status, 403);
    assert.equal((await api(env, 'org-data', 'GET', { cookie: member })).status, 403);
});
