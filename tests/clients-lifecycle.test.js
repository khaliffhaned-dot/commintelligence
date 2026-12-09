import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, bizSignUp, site } from './helpers.js';
import { sha256 } from '../functions/_lib/intel.js';
import { purgeArchivedClients, RETENTION_DAYS_ARCHIVED } from '../functions/_lib/clientstore.js';
import { onRequestGet as clientsGet } from '../functions/api/clients.js';

const NOW = () => Math.floor(Date.now() / 1000);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const GIF = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

/** An in-memory stand-in for the R2 bucket. */
function fakeR2() {
    const store = new Map();
    return {
        store,
        put: async (k, v, o) => { store.set(k, { v, o }); },
        get: async (k) => (store.has(k) ? { body: store.get(k).v, httpMetadata: store.get(k).o && store.get(k).o.httpMetadata } : null),
        delete: async (k) => { for (const x of [].concat(k)) store.delete(x); },
        list: async ({ prefix }) => ({ objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
    };
}

let memberCounter = 0;
/** Adds a person with the given role to an organisation and returns their session cookie and id. */
async function addMember(env, org, role = 'member') {
    const id = crypto.randomUUID();
    const token = 'tok-' + id;
    env.sql.prepare('INSERT INTO users (id, email, name, password_hash, salt, created_at, email_verified_at) VALUES (?,?,?,?,?,?,?)').run(id, `m${++memberCounter}-${id.slice(0, 4)}@example.com`, 'Member ' + memberCounter, 'ab'.repeat(32), '00'.repeat(16), NOW(), NOW());
    env.sql.prepare('INSERT INTO memberships (user_id, org_id, role) VALUES (?,?,?)').run(id, org.id, role);
    env.sql.prepare('INSERT INTO sessions (token_hash, user_id, org_id, created_at, expires_at, last_used_at) VALUES (?,?,?,?,?,?)').run(await sha256(token), id, org.id, NOW(), NOW() + 99999, NOW());
    return { id, cookie: 'session=' + token };
}
const mkClient = async (env, u, name, extra = {}) => (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site(name, extra) })).body.id;
const list = async (env, who, qs = '') => (await api(env, 'clients', 'GET', { cookie: who.cookie, qs })).body;

// ---------------------------------------------------------------- viewer role
test('viewer role: can read what they may see, cannot change anything, can still manage their own sign-in', async () => {
    const env = makeEnv({ extra: { MFA_ENCRYPTION_KEY: 'k'.repeat(40) } });
    const owner = await bizSignUp(env, { orgName: 'Viewer Agency' });
    await mkClient(env, owner, 'Visible Client');
    const viewer = await addMember(env, owner.org, 'viewer');

    assert.equal((await list(env, viewer)).clients.length, 1, 'a viewer reads the client list');
    assert.equal((await api(env, 'plan', 'GET', { cookie: viewer.cookie })).status, 200);
    for (const [route, method, body] of [['clients', 'POST', site('Nope')], ['claim', 'POST', { claim: 'Something to check here' }], ['ai', 'POST', { prompt: 'hello' }], ['contacts', 'POST', { name: 'X' }], ['org-data', 'DELETE', {}]]) {
        const r = await api(env, route, method, { cookie: viewer.cookie, body });
        assert.equal(r.status, 403, `${method} ${route}`);
        if (route !== 'org-data') assert.equal(r.body.code, 'read_only', route);
    }
    assert.equal((await api(env, 'mfa', 'GET', { cookie: viewer.cookie })).status, 200, 'own security settings still work');
    assert.equal((await api(env, 'mfa', 'POST', { cookie: viewer.cookie, body: { action: 'begin', password: 'whatever-123456' } })).status, 401, 'reaches the handler (wrong password), not the read-only gate');
    assert.equal((await api(env, 'sessions', 'GET', { cookie: viewer.cookie })).status, 200);

    // Owners can invite viewers.
    assert.equal((await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'new.viewer@example.com', role: 'viewer' } })).status, 200);
    assert.equal((await api(env, 'team', 'POST', { cookie: owner.cookie, body: { email: 'bad.role@example.com', role: 'superuser' } })).status, 400);
});

// ---------------------------------------------------------------- archive / restore / purge
test('archive: delete hides a client and pauses collection; restore brings it back; the name stays reserved; owners only', async () => {
    const env = makeEnv();
    const owner = await bizSignUp(env, { orgName: 'Archive Agency' });
    const member = await addMember(env, owner.org, 'member');
    const id = await mkClient(env, owner, 'Archivable');
    env.sql.prepare('INSERT INTO wa_connections (id, org_id, client_id, phone_number_id, created_at) VALUES (?,?,?,?,?)').run('c1', owner.org.id, id, '999', NOW());

    assert.equal((await api(env, 'clients', 'DELETE', { cookie: member.cookie, qs: '?id=' + id })).status, 403, 'members cannot archive');
    const arch = await api(env, 'clients', 'DELETE', { cookie: owner.cookie, qs: '?id=' + id });
    assert.equal(arch.status, 200);
    assert.equal(arch.body.archived, true);
    assert.equal((await list(env, owner)).clients.length, 0, 'gone from the active list');
    assert.equal(env.sql.prepare('SELECT include_in_coverage AS i FROM wa_connections').get().i, 0, 'WhatsApp collection is paused');

    // Hidden everywhere it is used.
    assert.equal((await api(env, 'client-coverage', 'GET', { cookie: owner.cookie, qs: '?clientId=' + id })).status, 404);
    assert.equal((await api(env, 'reputation', 'GET', { cookie: owner.cookie, qs: '?clientId=' + id })).status, 404);
    assert.equal((await api(env, 'objectives', 'POST', { cookie: owner.cookie, body: { name: 'O', metric: 'volume', comparator: 'gte', target: 1, days: 30, clientId: id } })).status, 400, 'no new work for an archived client');
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: owner.cookie, qs: '?id=' + id, body: { homeState: 'Perak' } })).status, 409, 'it cannot be edited while archived');

    // The archived list is for owners, with the date it will be deleted for good.
    assert.equal((await list(env, member, '?archived=1')).error !== undefined, true);
    const archivedList = await list(env, owner, '?archived=1');
    assert.equal(archivedList.clients.length, 1);
    assert.ok(Math.abs(archivedList.clients[0].purgeAt - (NOW() + RETENTION_DAYS_ARCHIVED * 86400)) < 5);

    // The name is still taken.
    const dup = await api(env, 'clients', 'POST', { cookie: owner.cookie, body: site('Archivable') });
    assert.equal(dup.status, 409);
    assert.match(dup.body.error, /archived/i);

    // Restore: owners only, and the plan's cap still applies.
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: member.cookie, qs: '?id=' + id, body: { archived: false } })).status, 403);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: owner.cookie, qs: '?id=' + id, body: { archived: false } })).status, 200);
    assert.equal((await list(env, owner)).clients.length, 1, 'back in the list');
    assert.equal(env.sql.prepare('SELECT include_in_coverage AS i FROM wa_connections').get().i, 0, 'WhatsApp stays paused: the owner turns it back on deliberately');
    assert.ok(env.sql.prepare("SELECT 1 FROM audit_log WHERE action = 'client.restore'").get());
});

test('archive: permanent deletion needs the client archived first; restoring respects the plan cap', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Cap Agency' }); // Free: 3 clients
    const ids = [];
    for (const n of ['One', 'Two', 'Three']) ids.push(await mkClient(env, u, 'Client ' + n));
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + ids[0] + '&permanent=1' })).status, 409, 'cannot skip the archive step');
    await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + ids[0] });
    await mkClient(env, u, 'Client Four'); // the archived one no longer counts against the cap
    const blocked = await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + ids[0], body: { archived: false } });
    assert.equal(blocked.status, 402, 'a restore cannot exceed the plan');
    assert.equal(blocked.body.code, 'plan_limit');
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + ids[0] + '&permanent=1' })).status, 200);
});

test('archive: clients archived longer than the retention period are purged with everything that belongs to them, and others are not', async () => {
    const env = makeEnv();
    env.REPORTS = fakeR2();
    const owner = await bizSignUp(env, { orgName: 'Purge Agency' });
    const old = await mkClient(env, owner, 'Old Archived', { logoUrl: PNG });
    const recent = await mkClient(env, owner, 'Recent Archived');
    const live = await mkClient(env, owner, 'Still Active');
    env.sql.prepare('INSERT INTO wa_messages (id, org_id, client_id, direction, text, published_at, fetched_at) VALUES (?,?,?,?,?,?,?)').run('m1', owner.org.id, old, 'inbound', 'old client message', NOW(), NOW());
    await api(env, 'clients', 'DELETE', { cookie: owner.cookie, qs: '?id=' + old });
    await api(env, 'clients', 'DELETE', { cookie: owner.cookie, qs: '?id=' + recent });
    assert.ok([...env.REPORTS.store.keys()].some((k) => k.endsWith('/logos/' + old)), 'the logo is in R2 before the purge');

    env.sql.prepare('UPDATE clients SET archived_at = ? WHERE id = ?').run(NOW() - (RETENTION_DAYS_ARCHIVED + 1) * 86400, old);
    env.sql.prepare('UPDATE clients SET archived_at = ? WHERE id = ?').run(NOW() - (RETENTION_DAYS_ARCHIVED - 1) * 86400, recent);
    assert.equal(await purgeArchivedClients(env), 1);

    const n = (sql, ...a) => env.sql.prepare(sql).get(...a).n;
    assert.equal(n('SELECT COUNT(*) AS n FROM clients WHERE id = ?', old), 0, 'the old archived client is gone');
    assert.equal(n('SELECT COUNT(*) AS n FROM wa_messages WHERE client_id = ?', old), 0, 'and its data');
    assert.ok(![...env.REPORTS.store.keys()].some((k) => k.endsWith('/logos/' + old)), 'and its logo file');
    assert.equal(n('SELECT COUNT(*) AS n FROM clients WHERE id = ?', recent), 1, 'a client archived 29 days ago is kept');
    assert.equal(n('SELECT COUNT(*) AS n FROM clients WHERE id = ?', live), 1, 'an active client is never purged');
    assert.ok(env.sql.prepare("SELECT 1 FROM audit_log WHERE action = 'client.purge' AND target = ?").get(old), 'the purge is audited');
});

// ---------------------------------------------------------------- logos
test('logos: stored in R2, served only to people who may see the client, replaceable and removable; the list carries an address, not the image', async () => {
    const env = makeEnv();
    env.REPORTS = fakeR2();
    const a = await bizSignUp(env, { orgName: 'Logo Agency' });
    const b = await bizSignUp(env, { orgName: 'Other Logo Agency' });
    const id = await mkClient(env, a, 'Logo Client', { logoUrl: PNG });

    const row = (await list(env, a)).clients[0];
    assert.match(row.logoUrl, /^\/api\/client-logo\?id=/);
    assert.ok(!JSON.stringify(row).includes('base64'), 'no image data in the list');
    assert.equal(env.sql.prepare('SELECT logo_data_url AS d, logo_key AS k FROM clients WHERE id = ?').get(id).d, null, 'not kept in the database');
    assert.ok(env.REPORTS.store.has(`${a.org.id}/logos/${id}`));

    const served = await api(env, 'client-logo', 'GET', { cookie: a.cookie, qs: '?id=' + id });
    assert.equal(served.status, 200);
    const res = await (await import('../functions/api/client-logo.js')).onRequestGet({ request: new Request('https://x/api/client-logo?id=' + id), env, data: { auth: { org: { id: a.org.id }, user: { id: 'u' }, role: 'owner' } } });
    assert.equal(res.headers.get('Content-Type'), 'image/png');
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.match(res.headers.get('Cache-Control'), /private/);
    assert.equal((await api(env, 'client-logo', 'GET', { cookie: b.cookie, qs: '?id=' + id })).status, 404, 'another organisation cannot fetch it');
    assert.equal((await api(env, 'client-logo', 'GET', {})).status, 401);

    // Sending back the address we gave the browser leaves the logo alone; a new image replaces it; null removes it.
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: a.cookie, qs: '?id=' + id, body: { logoUrl: row.logoUrl, homeState: 'Perak' } })).status, 200);
    assert.ok(env.REPORTS.store.has(`${a.org.id}/logos/${id}`), 'unchanged');
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: a.cookie, qs: '?id=' + id, body: { logoUrl: GIF } })).status, 200);
    assert.equal(env.REPORTS.store.get(`${a.org.id}/logos/${id}`).o.httpMetadata.contentType, 'image/gif', 'replaced');
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: a.cookie, qs: '?id=' + id, body: { logoUrl: 'https://evil.example/x.png' } })).status, 400, 'external images are refused');
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: a.cookie, qs: '?id=' + id, body: { logoUrl: null } })).status, 200);
    assert.ok(!env.REPORTS.store.has(`${a.org.id}/logos/${id}`), 'removed from R2');
    assert.equal((await list(env, a)).clients[0].logoUrl, undefined);
    assert.equal((await api(env, 'client-logo', 'GET', { cookie: a.cookie, qs: '?id=' + id })).status, 404);
});

test('logos: older clients with an inline logo still work, and without R2 the logo falls back to the database', async () => {
    const env = makeEnv();
    const a = await bizSignUp(env, { orgName: 'Legacy Logo Agency' });
    const id = await mkClient(env, a, 'No R2 Client', { logoUrl: PNG });
    assert.equal(env.sql.prepare('SELECT logo_data_url AS d FROM clients WHERE id = ?').get(id).d, PNG, 'no bucket bound: stored inline');
    assert.equal((await api(env, 'client-logo', 'GET', { cookie: a.cookie, qs: '?id=' + id })).status, 200);
    const old = crypto.randomUUID();
    env.sql.prepare('INSERT INTO clients (id, org_id, name, logo_data_url, created_at, updated_at) VALUES (?,?,?,?,?,?)').run(old, a.org.id, 'Pre-R2 Client', PNG, 1, 1);
    assert.match((await list(env, a)).clients.find((c) => c.id === old).logoUrl, /client-logo/, 'the list never ships the image');
    assert.equal((await api(env, 'client-logo', 'GET', { cookie: a.cookie, qs: '?id=' + old })).status, 200);
});

// ---------------------------------------------------------------- pagination and search
test('list: paginates, searches by name, reports the total, and caps the page size', async () => {
    const env = makeEnv();
    const u = await bizSignUp(env, { orgName: 'Page Agency' });
    for (const n of ['Alpha Bank', 'Alpha Foods', 'Beta Bank', 'Gamma Retail', 'Delta Bank']) await mkClient(env, u, n);
    const p1 = await list(env, u, '?limit=2');
    assert.deepEqual(p1.clients.map((c) => c.name), ['Alpha Bank', 'Alpha Foods']);
    assert.equal(p1.total, 5);
    assert.deepEqual((await list(env, u, '?limit=2&offset=2')).clients.map((c) => c.name), ['Beta Bank', 'Delta Bank']);
    const bank = await list(env, u, '?q=BANK');
    assert.deepEqual(bank.clients.map((c) => c.name), ['Alpha Bank', 'Beta Bank', 'Delta Bank']);
    assert.equal(bank.total, 3);
    assert.equal((await list(env, u, '?q=%25')).clients.length, 0, 'a % in the search is not a wildcard');
    assert.equal((await list(env, u, '?limit=9999')).limit, 100, 'page size is capped');
});

// ---------------------------------------------------------------- restricted clients
async function restrictedFixture() {
    const env = makeEnv();
    env.REPORTS = fakeR2();
    const owner = await bizSignUp(env, { orgName: 'Access Agency' });
    const allowed = await addMember(env, owner.org, 'member');
    const denied = await addMember(env, owner.org, 'member');
    const open = await mkClient(env, owner, 'Open Client');
    const secret = await mkClient(env, owner, 'Secret Client', { logoUrl: PNG });
    const org = owner.org.id;
    env.sql.prepare("INSERT INTO objectives (id, name, metric, comparator, target, days, created_at, org_id, client_id) VALUES ('o-secret', 'Secret objective', 'volume', 'gte', 1, 30, 1, ?, ?)").run(org, secret);
    env.sql.prepare("INSERT INTO objectives (id, name, metric, comparator, target, days, created_at, org_id, client_id) VALUES ('o-open', 'Open objective', 'volume', 'gte', 1, 30, 1, ?, ?)").run(org, open);
    env.sql.prepare("INSERT INTO pitches (id, org_id, subject, status, created_at, updated_at, client_id) VALUES ('p-secret', ?, 'Secret pitch', 'Draft', 1, 1, ?)").run(org, secret);
    env.sql.prepare('INSERT INTO wa_connections (id, org_id, client_id, phone_number_id, created_at) VALUES (?,?,?,?,?)').run('c-secret', org, secret, '555', NOW());
    env.sql.prepare("INSERT INTO wa_messages (id, org_id, client_id, direction, text, published_at, fetched_at, risk, risk_conf, classified) VALUES ('m-secret', ?, ?, 'inbound', 'private-wa-text-secret', ?, ?, 'scam', 95, 1)").run(org, secret, NOW(), NOW());
    const set = await api(env, 'clients', 'PATCH', { cookie: owner.cookie, qs: '?id=' + secret, body: { restricted: true, accessUserIds: [allowed.id] } });
    assert.equal(set.status, 200);
    return { env, owner, allowed, denied, open, secret };
}

test('restricted clients: people who are not on the list cannot see the client or anything keyed to it, anywhere', async () => {
    const { env, owner, allowed, denied, secret } = await restrictedFixture();
    const text = async (who, route, qs = '') => JSON.stringify((await api(env, route, 'GET', { cookie: who.cookie, qs })).body);

    // Owner and the listed person see it; the other member does not.
    for (const who of [owner, allowed]) {
        assert.deepEqual((await list(env, who)).clients.map((c) => c.name).sort(), ['Open Client', 'Secret Client']);
        assert.equal((await api(env, 'client-coverage', 'GET', { cookie: who.cookie, qs: '?clientId=' + secret })).status, 200);
        assert.ok((await text(who, 'objectives')).includes('Secret objective'));
        assert.ok((await text(who, 'pitches')).includes('Secret pitch'));
        assert.ok((await text(who, 'whatsapp')).includes('c-secret'));
        assert.ok((await text(who, 'whatsapp', '?messages=1')).includes('private-wa-text-secret'));
        assert.equal((await api(env, 'client-logo', 'GET', { cookie: who.cookie, qs: '?id=' + secret })).status, 200);
    }
    assert.deepEqual((await list(env, denied)).clients.map((c) => c.name), ['Open Client']);
    assert.equal((await list(env, denied)).total, 1);
    for (const [route, qs] of [['client-coverage', '?clientId=' + secret], ['reputation', '?clientId=' + secret], ['report', '?clientId=' + secret], ['client-logo', '?id=' + secret], ['indicators', '?clientId=' + secret], ['objectives', '?clientId=' + secret]]) {
        const r = await api(env, route, 'GET', { cookie: denied.cookie, qs });
        assert.ok(r.status === 404 || r.status === 400 || (r.body && (r.body.objectives || []).length === 0), `${route} must not serve the hidden client (got ${r.status})`);
        assert.ok(!JSON.stringify(r.body).includes('Secret'), route + ' leaks nothing');
    }
    const objectives = await text(denied, 'objectives');
    assert.ok(!objectives.includes('Secret objective') && objectives.includes('Open objective'), 'objectives list');
    assert.ok(!(await text(denied, 'pitches')).includes('Secret pitch'), 'pitches list');
    assert.ok(!(await text(denied, 'whatsapp')).includes('c-secret'), 'WhatsApp connections');
    assert.ok(!(await text(denied, 'whatsapp', '?messages=1')).includes('private-wa-text-secret'), 'WhatsApp messages');
    assert.ok(!(await text(denied, 'risk', '?days=30')).includes('private-wa-text-secret'), 'risk flags');
    assert.ok((await text(owner, 'risk', '?days=30')).includes('private-wa-text-secret'), 'the owner still sees them');
    const ov = await api(env, 'overview', 'GET', { cookie: denied.cookie });
    assert.equal(ov.body.objectives.total, 1, 'the dashboard counts only what this person can see');
});

test('restricted clients: single-record actions on a hidden client are refused as not found', async () => {
    const { env, denied, secret } = await restrictedFixture();
    const as = (route, method, qs, body) => api(env, route, method, { cookie: denied.cookie, qs, body });
    assert.equal((await as('clients', 'PATCH', '?id=' + secret, { homeState: 'Perak' })).status, 404);
    assert.equal((await as('pitches', 'PATCH', '?id=p-secret', { subject: 'changed' })).status, 404);
    assert.equal((await as('pitches', 'DELETE', '?id=p-secret')).status, 404);
    assert.equal((await as('pitches', 'POST', '', { subject: 'new', clientId: secret })).status, 400, 'cannot attach a new pitch to it');
    assert.equal((await as('objectives', 'POST', '', { name: 'O', metric: 'volume', comparator: 'gte', target: 1, days: 30, clientId: secret })).status, 403, 'objectives are owner-only');
    assert.equal((await as('whatsapp', 'POST', '', { clientId: secret, phoneNumberId: '777' })).status, 403, 'members cannot connect WhatsApp at all');
    assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM pitches WHERE id = 'p-secret'").get().n, 1, 'nothing was changed or deleted');
});

test('restricted clients: only owners control access, the list must be real members, and access is cleaned up with the client', async () => {
    const { env, owner, allowed, denied, secret } = await restrictedFixture();
    const patch = (who, body) => api(env, 'clients', 'PATCH', { cookie: who.cookie, qs: '?id=' + secret, body });
    assert.equal((await patch(allowed, { restricted: false })).status, 403, 'even a listed member cannot change access');
    assert.equal((await patch(owner, { accessUserIds: ['not-a-member'] })).status, 400);
    const outsider = await bizSignUp(env, { orgName: 'Elsewhere' });
    const foreign = env.sql.prepare('SELECT id FROM users WHERE email = ?').get(outsider.email).id;
    assert.equal((await patch(owner, { accessUserIds: [foreign] })).status, 400, 'someone from another organisation cannot be granted access');

    // The owner sees who has access; a listed member does not get the list.
    const asOwner = (await list(env, owner)).clients.find((c) => c.id === secret);
    assert.equal(asOwner.restricted, true);
    assert.deepEqual(asOwner.accessUserIds, [allowed.id]);
    assert.equal((await list(env, allowed)).clients.find((c) => c.id === secret).accessUserIds, undefined);

    // Granting access takes effect at once; lifting the restriction shows it to everyone.
    assert.equal((await patch(owner, { accessUserIds: [allowed.id, denied.id] })).status, 200);
    assert.equal((await list(env, denied)).clients.length, 2);
    assert.equal((await patch(owner, { accessUserIds: [] })).status, 200);
    assert.equal((await list(env, denied)).clients.length, 1, 'restricted with nobody listed: owners only');
    assert.equal((await patch(owner, { restricted: false })).status, 200);
    assert.equal((await list(env, denied)).clients.length, 2);
    assert.ok(env.sql.prepare("SELECT detail FROM audit_log WHERE action = 'client.access'").get(), 'access changes are audited');

    // Removing the client removes its access rows, and removing a person's membership hides it again.
    await patch(owner, { restricted: true, accessUserIds: [allowed.id] });
    await api(env, 'clients', 'DELETE', { cookie: owner.cookie, qs: '?id=' + secret });
    await api(env, 'clients', 'DELETE', { cookie: owner.cookie, qs: '?id=' + secret + '&permanent=1' });
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM client_access').get().n, 0);
});

test('restricted clients: every API file that reads client-keyed data goes through the access module', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'functions', 'api');
    // Files that touch client-keyed tables or the clients table must use clientaccess.js, unless they are on this short, reviewed list.
    const reviewed = {
        'clients.js': 'owns the access rules (scopeSql)',
        'client-logo.js': 'uses loadClient',
        'team.js': 'membership only',
        'health.js': 'schema probe only, returns no data',
        'pilot-digest.js': 'site admin only (requireSiteAdmin): counts clients per organisation for the pilot digest; returns counts, never client rows',
    };
    const offenders = [];
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) {
        const src = fs.readFileSync(path.join(dir, f), 'utf8');
        const touches = /\bFROM clients\b|\bJOIN clients\b|client_id/.test(src);
        if (touches && !/clientaccess\.js/.test(src) && !reviewed[f] && !/clientstore\.js/.test(src)) offenders.push(f);
    }
    assert.deepEqual(offenders, [], 'these files read client data without the access module: ' + offenders.join(', '));
});

// ---------------------------------------------------------------- CSV
test('csv export: visible active clients only, spreadsheet formulas neutralised, audited', async () => {
    const env = makeEnv();
    const owner = await bizSignUp(env, { orgName: 'Csv Agency' });
    const member = await addMember(env, owner.org, 'member');
    await mkClient(env, owner, '=HYPERLINK("http://x","y")');
    await mkClient(env, owner, 'Plain, Co "Quoted"', { watchlist: { include: ['Plain Co', 'PCo'], exclude: ['Plain Jane'], competitors: [] } });
    const hidden = await mkClient(env, owner, 'Hidden One');
    await api(env, 'clients', 'PATCH', { cookie: owner.cookie, qs: '?id=' + hidden, body: { restricted: true, accessUserIds: [] } });
    const gone = await mkClient(env, owner, 'Archived One');
    await api(env, 'clients', 'DELETE', { cookie: owner.cookie, qs: '?id=' + gone });

    const csv = async (who) => (await clientsGet({ request: new Request('https://x/api/clients?format=csv'), env, data: { auth: { org: { id: owner.org.id }, user: { id: who.id || owner.id }, role: who === owner ? 'owner' : 'member' } } })).text();
    const ownerCsv = await csv(owner);
    assert.match(ownerCsv.split('\r\n')[0], /name,website,industry,home_state,include_terms,exclude_terms/);
    assert.ok(ownerCsv.includes("'=HYPERLINK"), 'a leading = is neutralised');
    assert.ok(ownerCsv.includes('"Plain, Co ""Quoted"""'), 'commas and quotes are escaped');
    assert.ok(ownerCsv.includes('Plain Co; PCo'));
    assert.ok(ownerCsv.includes('Hidden One'), 'the owner exports restricted clients too');
    assert.ok(!ownerCsv.includes('Archived One'), 'archived clients are not exported');
    const memberCsv = await csv(member);
    assert.ok(!memberCsv.includes('Hidden One'), 'a member never exports a client they cannot see');
    assert.ok(env.sql.prepare("SELECT 1 FROM audit_log WHERE action = 'client.export'").get(), 'exports are audited');
});

test('csv import: a dry run checks every row and saves nothing; the real import adds the good rows, flags the bad, and respects the plan', async () => {
    const env = makeEnv();
    const owner = await bizSignUp(env, { orgName: 'Import Agency' });
    await mkClient(env, owner, 'Existing Co', { website: 'https://existing.example.com' });
    const csv = [
        'Name,Website,Industry,Home State,Include Terms,Exclude Terms',
        'Fresh Bank,https://freshbank.example.com,Banking & Finance,Selangor,Fresh Bank; FBank,Fresh Jane',
        'Existing Co,https://other.example.com,Healthcare,,,',
        'No Site,,Healthcare,,,',
        'Bad Sector,https://badsector.example.com,Made Up,,,',
        'Local Host,http://localhost,Healthcare,,,',
        'Good Two,https://goodtwo.example.com,Healthcare,Perak,,',
        'Dup Site,https://freshbank.example.com,Healthcare,,,',
    ].join('\r\n');
    const run = (dryRun) => api(env, 'clients', 'POST', { cookie: owner.cookie, body: { csv, dryRun } });

    const dry = await run(true);
    assert.equal(dry.status, 200);
    assert.equal(dry.body.dryRun, true);
    assert.deepEqual([dry.body.added, dry.body.rejected], [2, 5]);
    assert.equal((await list(env, owner)).clients.length, 1, 'a dry run saves nothing');
    const byName = Object.fromEntries(dry.body.results.map((r) => [r.name, r]));
    assert.equal(byName['Fresh Bank'].ok, true);
    assert.match(byName['Existing Co'].error, /already have a client with that name/);
    assert.match(byName['No Site'].error, /website/i);
    assert.match(byName['Bad Sector'].error, /industry/i);
    assert.match(byName['Local Host'].error, /public website/i);
    assert.match(byName['Dup Site'].error, /website/i, 'a row duplicating an earlier row in the same file is caught');
    assert.equal(byName['Fresh Bank'].row, 2, 'row numbers match the spreadsheet');

    const real = await run(false);
    assert.deepEqual([real.body.added, real.body.rejected], [2, 5]);
    const after = (await list(env, owner)).clients;
    assert.equal(after.length, 3);
    const fresh = after.find((c) => c.name === 'Fresh Bank');
    assert.equal(fresh.homeState, 'Selangor');
    assert.deepEqual(fresh.watchlist.include, ['Fresh Bank', 'FBank']);
    assert.ok(env.sql.prepare("SELECT detail FROM audit_log WHERE action = 'client.import'").get().detail.startsWith('csv: 2 added'));

    assert.equal((await api(env, 'clients', 'POST', { cookie: owner.cookie, body: { csv: 'website\nhttps://x.example.com' } })).status, 400, 'a name column is required');
    assert.equal((await api(env, 'clients', 'POST', { cookie: owner.cookie, body: { csv: 'name,website,industry' } })).status, 400, 'a header with no rows');

    const free = await signUp(env, { orgName: 'Tiny Free Agency' }); // 3 clients on Free
    const many = ['name,website,industry'].concat(Array.from({ length: 5 }, (_, i) => `F${i},https://f${i}.example.com,Healthcare`)).join('\n');
    const capped = await api(env, 'clients', 'POST', { cookie: free.cookie, body: { csv: many } });
    assert.equal(capped.body.added, 3, 'the plan cap stops the import part-way');
    assert.equal(capped.body.results.filter((r) => /plan allows/.test(r.error || '')).length, 2);
});

// ---------------------------------------------------------------- metering of website detection
test('website detection is metered against the plan, per organisation', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('<html><head><title>PayCo</title></head><body><h1>Payments</h1><p>Mobile wallet for merchants and shops everywhere.</p></body></html>', { headers: { 'Content-Type': 'text/html' } });
    try {
        const ai = { run: async () => ({ response: { sector: 'Technology & Digital', confidence: 80, description: 'Payments.', names: [] } }) };
        const env = makeEnv({ ai });
        const a = await signUp(env, { orgName: 'Detect Free A' });
        const b = await signUp(env, { orgName: 'Detect Free B' });
        const go = (who) => api(env, 'client-detect', 'POST', { cookie: who.cookie, body: { url: 'https://payco.example.com' } });
        for (let i = 0; i < 5; i++) assert.equal((await go(a)).status, 200, 'check ' + (i + 1));
        const over = await go(a);
        assert.equal(over.status, 402);
        assert.equal(over.body.code, 'plan_limit');
        assert.equal(over.body.metric, 'client_detect');
        assert.equal((await go(b)).status, 200, 'another organisation is unaffected');
        env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(a.org.id);
        assert.equal((await go(a)).status, 200, 'Business is unmetered');
    } finally { globalThis.fetch = realFetch; }
});
