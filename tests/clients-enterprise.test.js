import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, bizSignUp, site } from './helpers.js';

const NOW = () => Math.floor(Date.now() / 1000);
const q = (env, sql, ...a) => env.sql.prepare(sql).all(...a);
const auditActions = (env, orgId) => q(env, 'SELECT action, target, detail FROM audit_log WHERE org_id = ? ORDER BY created_at, rowid', orgId);

test('clients: creating and importing are audited, like editing and deleting', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Audit Agency' });
    const made = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Alpha Corp') });
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: { import: [{ name: 'Imported One' }, { name: 'Imported Two' }] } });
    const log = auditActions(env, u.org.id).filter((a) => a.action.startsWith('client.'));
    assert.deepEqual(log.map((a) => a.action), ['client.create', 'client.import']);
    assert.equal(log[0].target, 'Alpha Corp');
    assert.match(log[1].detail, /2 added/);
    assert.ok(!JSON.stringify(log).includes('http'), 'no website addresses or logos in the log');
    await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + made.body.id });
    await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + made.body.id + '&permanent=1' });
    assert.ok(auditActions(env, u.org.id).some((a) => a.action === 'client.archive'));
    assert.ok(auditActions(env, u.org.id).some((a) => a.action === 'client.delete'));
});

test('clients: the number of clients follows the plan; a downgrade keeps existing clients but blocks new ones', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Free Agency' }); // new organisations are on Free: 3 clients
    assert.equal((await api(env, 'clients', 'GET', { cookie: u.cookie })).body.max, 3);
    for (const n of ['One', 'Two', 'Three']) assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Client ' + n) })).status, 200);
    const blocked = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Client Four') });
    assert.equal(blocked.status, 402);
    assert.equal(blocked.body.code, 'plan_limit');
    assert.equal(blocked.body.limit, 3);
    const imp = await api(env, 'clients', 'POST', { cookie: u.cookie, body: { import: [{ name: 'Imp A' }] } });
    assert.equal(imp.body.added, 0, 'import respects the plan too');
    assert.equal(imp.body.planLimit, 3);
    assert.equal((await api(env, 'plan', 'GET', { cookie: u.cookie })).body.clients.used, 3);

    env.sql.prepare("UPDATE orgs SET plan = 'pro' WHERE id = ?").run(u.org.id);
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Client Four') })).status, 200, 'upgrading lifts the cap at once');

    env.sql.prepare("UPDATE orgs SET plan = 'free' WHERE id = ?").run(u.org.id);
    assert.equal((await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients.length, 4, 'a downgrade never hides or deletes clients');
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Client Five') })).status, 402);
});

test('clients: the industry must come from the platform list, but an unchanged legacy value is left alone', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Sector Agency' });
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Bad Sector', { industry: 'Made Up Industry' }) })).status, 400);
    const id = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Good Sector', { industry: 'Healthcare' }) })).body.id;
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + id, body: { industry: 'Nonsense' } })).status, 400);
    env.sql.prepare("UPDATE clients SET industry = 'Legacy Free Text' WHERE id = ?").run(id);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + id, body: { industry: 'Legacy Free Text', homeState: 'Perak' } })).status, 200, 'resending the same legacy value does not block other edits');
});

test('clients: two people editing at once cannot silently overwrite each other', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Team Agency' });
    const id = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Shared Client') })).body.id;
    const load = async () => (await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients[0];
    const patch = (body) => api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + id, body });

    const first = await load();                  // both people load the same version
    assert.ok(first.updatedAt > 0);
    const a = await patch({ homeState: 'Perak', expectedUpdatedAt: first.updatedAt });
    assert.equal(a.status, 200);
    assert.ok(a.body.updatedAt > first.updatedAt, 'the version always moves forward, even within one second');

    const b = await patch({ homeState: 'Johor', expectedUpdatedAt: first.updatedAt }); // the second person still holds the old version
    assert.equal(b.status, 409);
    assert.equal(b.body.code, 'conflict');
    assert.equal(b.body.current.homeState, 'Perak', 'the refusal carries the current version');
    assert.equal((await load()).homeState, 'Perak', 'the first edit was not overwritten');

    assert.equal((await patch({ homeState: 'Johor', expectedUpdatedAt: a.body.updatedAt })).status, 200, 'after reloading, the edit goes through');
    assert.equal((await patch({ industry: 'Other' })).status, 200, 'callers that send no version keep working');
});

test('clients: a simultaneous write loses cleanly because the update itself is conditional', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Race Agency' });
    const id = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Racy Client') })).body.id;
    // Another editor's write lands between this request's read and its write.
    const realPrepare = env.DB.prepare;
    let interfered = false;
    env.DB.prepare = (sql) => {
        if (!interfered && /^UPDATE clients SET name/.test(sql)) { interfered = true; env.sql.prepare('UPDATE clients SET updated_at = updated_at + 50, home_state = ? WHERE id = ?').run('Kedah', id); }
        return realPrepare(sql);
    };
    const r = await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + id, body: { homeState: 'Perak' } });
    env.DB.prepare = realPrepare;
    assert.equal(r.status, 409);
    assert.equal(r.body.current.homeState, 'Kedah');
});

test('clients: names are unique per organisation in the database itself, ignoring case', async () => {
    const env = makeEnv();
    const a = await bizSignUp(env, { orgName: 'Org A' });
    const b = await bizSignUp(env, { orgName: 'Org B' });
    await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Petronas') });
    assert.throws(() => env.sql.prepare("INSERT INTO clients (id, org_id, name, created_at, updated_at) VALUES ('x', ?, 'PETRONAS', 1, 1)").run(a.org.id), /UNIQUE/);
    assert.doesNotThrow(() => env.sql.prepare("INSERT INTO clients (id, org_id, name, created_at, updated_at) VALUES ('y', ?, 'PETRONAS', 1, 1)").run(b.org.id));
});

test('clients: deleting one removes everything that belongs to it, including its WhatsApp connection and messages, and nothing else', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Delete Agency' });
    const other = await bizSignUp(env, { orgName: 'Other Agency' });
    const keep = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Keeper') })).body.id;
    const gone = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Goner') })).body.id;
    const otherClient = (await api(env, 'clients', 'POST', { cookie: other.cookie, body: site('Elsewhere') })).body.id;

    const wa = (org, client, pn) => {
        env.sql.prepare('INSERT INTO wa_connections (id, org_id, client_id, phone_number_id, created_at) VALUES (?,?,?,?,?)').run('c-' + pn, org, client, pn, NOW());
        env.sql.prepare("INSERT INTO wa_messages (id, org_id, client_id, direction, text, published_at, fetched_at) VALUES (?,?,?,'inbound','private client message',?,?)").run('m-' + pn, org, client, NOW(), NOW());
    };
    wa(u.org.id, gone, '111'); wa(u.org.id, keep, '222'); wa(other.org.id, otherClient, '333');
    env.sql.prepare("INSERT INTO pitches (id, org_id, subject, status, created_at, updated_at, client_id) VALUES ('p1', ?, 'Pitch', 'draft', 1, 1, ?)").run(u.org.id, gone);
    env.sql.prepare("INSERT INTO objectives (id, name, metric, comparator, target, days, created_at, org_id, client_id) VALUES ('o1', 'Obj', 'volume', 'gte', 1, 30, 1, ?, ?)").run(u.org.id, gone);

    assert.equal((await api(env, 'clients', 'DELETE', { cookie: other.cookie, qs: '?id=' + gone })).status, 404, 'another organisation cannot delete it');
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + gone })).status, 200, 'archive');
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + gone + '&permanent=1' })).status, 200, 'permanent delete');

    const n = (sql, ...a) => env.sql.prepare(sql).get(...a).n;
    assert.equal(n('SELECT COUNT(*) AS n FROM wa_connections WHERE client_id = ?', gone), 0, 'its WhatsApp connection is gone');
    assert.equal(n('SELECT COUNT(*) AS n FROM wa_messages WHERE client_id = ?', gone), 0, 'its stored messages are gone');
    assert.equal(n('SELECT COUNT(*) AS n FROM objectives WHERE client_id = ?', gone), 0);
    assert.equal(env.sql.prepare("SELECT client_id FROM pitches WHERE id = 'p1'").get().client_id, null, 'pitches stay, detached');
    assert.equal(n('SELECT COUNT(*) AS n FROM wa_connections WHERE client_id = ?', keep), 1, 'a different client in the same organisation is untouched');
    assert.equal(n('SELECT COUNT(*) AS n FROM wa_messages WHERE client_id = ?', otherClient), 1, 'so is another organisation');
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + gone })).status, 404, 'deleting twice is a clean 404');
});

test('clients: a failure part-way through deleting leaves the client in place (all or nothing)', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Atomic Agency' });
    const id = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Atomic') })).body.id;
    const realBatch = env.DB.batch;
    // A stand-in for D1's transactional batch: statements run, and any failure rolls everything back.
    env.DB.batch = async (list) => {
        env.sql.exec('BEGIN');
        try { const out = []; for (const s of list.slice(0, -1)) out.push(await s.run()); throw new Error('simulated failure before the final statement'); }
        catch (e) { env.sql.exec('ROLLBACK'); throw e; }
    };
    env.sql.prepare('UPDATE clients SET archived_at = ? WHERE id = ?').run(NOW(), id); // already archived, so only the permanent step is under test
    const r = await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + id + '&permanent=1' }).catch((e) => ({ status: 500, error: e }));
    env.DB.batch = realBatch;
    assert.ok(r.status >= 500 || r.error, 'the failure is not reported as success');
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM clients WHERE id = ?').get(id).n, 1, 'the client is still there');
    assert.ok(!auditActions(env, u.org.id).some((a) => a.action === 'client.delete'), 'and no deletion was recorded');
});
