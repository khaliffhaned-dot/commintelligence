import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, site, makeDb } from './helpers.js';
import { routes } from '../scripts/route-map.mjs';
import { ROUTES } from '../functions/api/v1/_registry.js';
import { getTenantId, tenantKey, isTenantKey, TenantError } from '../functions/_lib/tenant.js';
import * as middleware from '../functions/api/_middleware.js';

// Two organisations. A holds data full of distinctive secrets. B is a separate customer. Everything B can do must leave A untouched and
// invisible: every GET route is called as B, and B tries to read, change, delete and attach to A's records by id.
const SECRET = 'ZZ-SECRET-A';
const { sql: schema } = makeDb();
const TENANT_TABLES = schema.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name).filter((t) => schema.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'org_id'));

/** A fake R2 that records every key it is asked about. */
const bucket = () => { const m = new Map(), touched = []; const k = (key) => { touched.push(key); return key; };
    return { m, touched,
        put: async (key, v) => { m.set(k(key), v); }, get: async (key) => (m.has(k(key)) ? { body: String(m.get(key)), arrayBuffer: async () => new ArrayBuffer(0), httpMetadata: {} } : null),
        head: async (key) => (m.has(k(key)) ? {} : null), delete: async (keys) => { for (const x of [].concat(keys)) { k(x); m.delete(x); } },
        list: async ({ prefix = '' } = {}) => { touched.push(prefix); return { objects: [...m.keys()].filter((x) => x.startsWith(prefix)).map((key) => ({ key, size: 1, uploaded: new Date() })), truncated: false }; } }; };

/** Wraps the test database so every statement actually executed is recorded with its bound values. */
function record(env, log) {
    const prepare = env.DB.prepare;
    env.DB.prepare = (q) => {
        const wrap = (st, args) => ({
            bind: (...a) => wrap(st.bind(...a), a),
            first: () => { log.push({ q, args }); return st.first(); },
            all: () => { log.push({ q, args }); return st.all(); },
            run: () => { log.push({ q, args }); return st.run(); },
        });
        return wrap(prepare(q), []);
    };
}

let ip = 0;
/** Runs one request through the real middleware and the route module, returning the status and the raw text. */
async function call(env, route, method, { cookie, qs = '', body, headers = {} } = {}) {
    const mod = ROUTES['/api/' + route];
    const handler = mod['onRequest' + method.charAt(0) + method.slice(1).toLowerCase()];
    const init = { method, headers: { 'CF-Connecting-IP': `10.5.${Math.floor(++ip / 250)}.${ip % 250}`, 'X-Requested-With': 'fetch', ...headers } };
    if (cookie) init.headers.Cookie = cookie;
    if (body !== undefined) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
    const request = new Request(`https://app.example.com/api/${route}${qs}`, init);
    const data = {};
    const res = await middleware.onRequest({ request, env, data, next: () => handler({ request, env, data }) });
    return { status: res.status, text: await res.text() };
}

async function world() {
    const REPORTS = bucket();
    const env = makeEnv({ extra: { REPORTS } });
    const A = await signUp(env, { orgName: 'Agency A', email: 'owner-a@secret-a.example' });
    const B = await signUp(env, { orgName: 'Agency B', email: 'owner-b@agency-b.example' });
    const orgA = env.sql.prepare("SELECT id FROM orgs WHERE name = 'Agency A'").get().id;
    const orgB = env.sql.prepare("SELECT id FROM orgs WHERE name = 'Agency B'").get().id;
    const userA = env.sql.prepare("SELECT id FROM users WHERE email = 'owner-a@secret-a.example'").get().id;
    const ok = (r, what) => { assert.equal(r.status, 200, `seeding ${what}: ${r.status} ${JSON.stringify(r.body)}`); return r.body; };

    const clientA = (ok(await api(env, 'clients', 'POST', { cookie: A.cookie, body: site(`${SECRET} Client`) }), 'client').client || {}).id
        || env.sql.prepare('SELECT id FROM clients WHERE org_id = ?').get(orgA).id;
    ok(await api(env, 'contacts', 'POST', { cookie: A.cookie, body: { name: `${SECRET} Person`, outlet: `${SECRET} Outlet`, email: 'person@secret-a.example' } }), 'contact');
    ok(await api(env, 'pitches', 'POST', { cookie: A.cookie, body: { subject: `${SECRET} pitch`, clientId: clientA, status: 'Sent' } }), 'pitch');
    ok(await api(env, 'objectives', 'POST', { cookie: A.cookie, body: { name: `${SECRET} objective`, metric: 'volume', comparator: 'atleast', target: 1, days: 7 } }), 'objective');
    ok(await api(env, 'indicators', 'POST', { cookie: A.cookie, body: { name: `${SECRET} indicator`, stage: 'outcome', clientId: clientA } }), 'indicator');
    const indicatorA = env.sql.prepare('SELECT id FROM indicators WHERE org_id = ?').get(orgA).id;
    ok(await api(env, 'indicator-values', 'POST', { cookie: A.cookie, body: { indicatorId: indicatorA, value: 5, date: '2026-01-01', note: SECRET } }), 'indicator value');
    ok(await api(env, 'team', 'POST', { cookie: A.cookie, body: { email: 'invitee@secret-a.example', role: 'member' } }), 'invite');
    env.sql.prepare("INSERT INTO tag_reviews (id, org_id, item_kind, item_id, field, ai_value, reviewer_value, reviewer_id, created_at) VALUES ('tr-a', ?, 'news', 'some-item', 'sentiment', 'Neutral', ?, ?, 1)").run(orgA, SECRET, userA);
    env.sql.prepare("INSERT INTO claim_checks (id, org_id, user_id, created_by, claim, verdict, confidence, evidence_json, spread_json, supporting_json, contradicting_json, model, prompt_version, content_hash, created_at) VALUES ('cc-a', ?, ?, ?, ?, 'Unverified', 'Low', '[]', '{}', '[]', '[]', 'm', 'v', 'h', 1)").run(orgA, userA, 'owner-a@secret-a.example', `${SECRET} claim`);
    const snapshotKey = `${orgA}/2026-01-01T00-00-00-000Z.json`;
    await REPORTS.put(snapshotKey, JSON.stringify({ secret: SECRET }));
    await REPORTS.put(`${orgA}/logos/${clientA}`, SECRET);
    REPORTS.touched.length = 0;

    const ids = {
        orgA, userA, clientA, indicatorA, snapshotKey,
        contactA: env.sql.prepare('SELECT id FROM contacts WHERE org_id = ?').get(orgA).id,
        pitchA: env.sql.prepare('SELECT id FROM pitches WHERE org_id = ?').get(orgA).id,
        objectiveA: env.sql.prepare('SELECT id FROM objectives WHERE org_id = ?').get(orgA).id,
        valueA: env.sql.prepare('SELECT id FROM indicator_values WHERE org_id = ?').get(orgA).id,
        inviteA: env.sql.prepare('SELECT id FROM invites WHERE org_id = ?').get(orgA).id,
    };
    ok(await api(env, 'clients', 'POST', { cookie: B.cookie, body: site('Agency B Client') }), 'B client'); // B has data of its own, so an empty answer proves nothing
    return { env, A, B, orgB, REPORTS, ids };
}

const snapshotOfA = (env, orgA) => JSON.stringify(TENANT_TABLES.filter((t) => !['sessions', 'usage', 'audit_log'].includes(t)).map((t) => [t, env.sql.prepare(`SELECT * FROM ${t} WHERE org_id = ? ORDER BY rowid`).all(orgA)]));

// ---- reading ----

test('sweep: no GET route, called as another organisation, shows any of A\'s data, whatever ids it is given', async () => {
    const { env, B, ids } = await world();
    const qs = '?' + new URLSearchParams({
        id: ids.clientA, clientId: ids.clientA, userId: ids.userA, inviteId: ids.inviteA, indicatorId: ids.indicatorA, key: ids.snapshotKey,
        orgId: ids.orgA, days: '30', limit: '50', archived: '0',
    });
    const swept = routes().filter((r) => r.area === 'session' && r.methods.includes('GET') && r.url !== '/api/trials' && r.url !== '/api/feeds'); // those two are platform-admin only
    assert.ok(swept.length >= 25, `the sweep covers ${swept.length} routes`);
    const leaks = [];
    for (const r of swept) {
        const res = await call(env, r.url.replace('/api/', ''), 'GET', { cookie: B.cookie, qs });
        for (const secret of [SECRET, ids.orgA, ids.clientA, ids.userA, 'secret-a.example']) if (res.text.includes(secret)) leaks.push(`${r.url} (${res.status}) leaked "${secret}"`);
    }
    assert.deepEqual(leaks, []);
});

test('sweep: A\'s own routes DO show A its data (so the test above is not passing on empty answers)', async () => {
    const { env, A, ids } = await world();
    for (const route of ['clients', 'contacts', 'pitches', 'objectives', 'indicators']) {
        const res = await call(env, route, 'GET', { cookie: A.cookie, qs: route === 'indicators' ? `?clientId=${ids.clientA}` : '' }); // client-level indicators are listed per client
        assert.ok(res.text.includes(SECRET), `${route}: A cannot see its own data`);
    }
});

// ---- writing ----

test('sweep: another organisation cannot change, delete or attach to A\'s records, and A\'s data is byte-for-byte unchanged', async () => {
    const { env, B, ids } = await world();
    const before = snapshotOfA(env, ids.orgA);
    const refused = [];
    const attempt = async (what, route, method, opts) => { const r = await call(env, route, method, { cookie: B.cookie, ...opts }); if (r.status === 200) refused.push(`${what}: got 200`); };

    await attempt('patch client', 'clients', 'PATCH', { qs: `?id=${ids.clientA}`, body: { name: 'hacked' } });
    await attempt('delete client', 'clients', 'DELETE', { qs: `?id=${ids.clientA}` });
    await attempt('delete client permanently', 'clients', 'DELETE', { qs: `?id=${ids.clientA}&permanent=1` });
    await attempt('patch contact', 'contacts', 'PATCH', { qs: `?id=${ids.contactA}`, body: { name: 'hacked' } });
    await attempt('delete contact', 'contacts', 'DELETE', { qs: `?id=${ids.contactA}` });
    await attempt('patch pitch', 'pitches', 'PATCH', { qs: `?id=${ids.pitchA}`, body: { status: 'Covered', subject: 'hacked' } });
    await attempt('delete pitch', 'pitches', 'DELETE', { qs: `?id=${ids.pitchA}` });
    await attempt('patch objective', 'objectives', 'PATCH', { qs: `?id=${ids.objectiveA}`, body: { name: 'hacked' } });
    await attempt('delete objective', 'objectives', 'DELETE', { qs: `?id=${ids.objectiveA}` });
    await attempt('patch indicator', 'indicators', 'PATCH', { qs: `?id=${ids.indicatorA}`, body: { name: 'hacked' } });
    await attempt('delete indicator', 'indicators', 'DELETE', { qs: `?id=${ids.indicatorA}` });
    await attempt('record a value on A\'s indicator', 'indicator-values', 'POST', { body: { indicatorId: ids.indicatorA, value: 99, date: '2026-01-02' } });
    await attempt('overwrite A\'s value', 'indicator-values', 'POST', { body: { indicatorId: ids.indicatorA, value: 99, date: '2026-01-01' } });
    await attempt('delete A\'s value', 'indicator-values', 'DELETE', { qs: `?id=${ids.valueA}` });
    await attempt('pitch about A\'s client', 'pitches', 'POST', { body: { subject: 'x', clientId: ids.clientA } });
    await attempt('objective on A\'s client', 'objectives', 'POST', { body: { name: 'x', metric: 'volume', comparator: 'atleast', target: 1, days: 7, clientId: ids.clientA } });
    await attempt('indicator on A\'s client', 'indicators', 'POST', { body: { name: 'x', stage: 'outcome', clientId: ids.clientA } });
    await attempt('remove A\'s member', 'team', 'DELETE', { qs: `?userId=${ids.userA}` });
    await attempt('cancel A\'s invite', 'team', 'DELETE', { qs: `?inviteId=${ids.inviteA}` });
    await attempt('change A\'s member role', 'team', 'PATCH', { body: { userId: ids.userA, role: 'viewer' } });
    await attempt('read A\'s snapshot', 'snapshots', 'GET', { qs: `?key=${encodeURIComponent(ids.snapshotKey)}` });
    await attempt('read A\'s logo', 'client-logo', 'GET', { qs: `?id=${ids.clientA}` });
    await attempt('coverage of A\'s client', 'client-coverage', 'GET', { qs: `?clientId=${ids.clientA}&days=30` });
    await attempt('review A\'s tag', 'tag-reviews', 'DELETE', { qs: '?id=tr-a' });
    assert.deepEqual(refused, [], 'something B did was accepted');
    assert.equal(snapshotOfA(env, ids.orgA), before, 'A\'s rows changed');
    assert.ok(env.sql.prepare('SELECT 1 FROM users WHERE id = ?').get(ids.userA), 'A\'s person is still there');
});

test('sweep: object-storage keys from the address cannot reach another organisation\'s files', async () => {
    const { env, A, B, ids, REPORTS } = await world();
    const orgPrefixed = encodeURIComponent(`${ids.orgA}/../${ids.orgA}/2026-01-01T00-00-00-000Z.json`);
    for (const key of [ids.snapshotKey, `${ids.orgA}/logos/${ids.clientA}`, orgPrefixed, '%2e%2e%2f' + ids.orgA, `backups/2026-01-01/manifest.json`, '', 'x']) {
        const asB = await call(env, 'snapshots', 'GET', { cookie: B.cookie, qs: `?key=${key.includes('%') ? key : encodeURIComponent(key)}` });
        assert.ok(asB.status === 404 || asB.status === 200 && !asB.text.includes(SECRET), `B read "${key}"`);
        assert.ok(!asB.text.includes(SECRET), `B saw A's file through "${key}"`);
    }
    const asA = await call(env, 'snapshots', 'GET', { cookie: A.cookie, qs: `?key=${encodeURIComponent(ids.snapshotKey)}` });
    assert.equal(asA.status, 200, 'A can read its own snapshot');
    assert.ok(asA.text.includes(SECRET));
    assert.ok(REPORTS.m.has(ids.snapshotKey));
});

// ---- every statement and every storage key, observed ----

test('sweep: while B is working, every statement on a tenant table is bound to B\'s organisation, and every storage key is B\'s own', async () => {
    const { env, B, orgB, ids, REPORTS } = await world();
    const log = [];
    record(env, log);
    const qs = '?' + new URLSearchParams({ id: ids.clientA, clientId: ids.clientA, indicatorId: ids.indicatorA, key: ids.snapshotKey, days: '30' });
    for (const r of routes().filter((r) => r.area === 'session' && r.methods.includes('GET') && r.url !== '/api/trials' && r.url !== '/api/feeds')) {
        await call(env, r.url.replace('/api/', ''), 'GET', { cookie: B.cookie, qs });
    }
    for (const [route, method, opts] of [['clients', 'POST', { body: site('B Second Client') }], ['contacts', 'POST', { body: { name: 'B Person' } }], ['objectives', 'POST', { body: { name: 'B obj', metric: 'volume', comparator: 'atleast', target: 1, days: 7 } }]]) {
        await call(env, route, method, { cookie: B.cookie, ...opts });
    }
    assert.ok(log.length > 100, `${log.length} statements were observed`);

    // Plumbing that runs before an organisation is known, or by secret, is reviewed separately (tenant-isolation.test.js): sessions, membership
    // lookups, invites. Everything else on a tenant table must carry B's organisation id as a bound value.
    const PLUMBING = new Set(['sessions', 'memberships', 'invites', 'trial_invites']);
    const touches = (q, t) => new RegExp(String.raw`\b(FROM|JOIN|UPDATE|INTO)\s+` + t + String.raw`\b`, 'i').test(q);
    const stray = [];
    for (const { q, args } of log) {
        const tables = TENANT_TABLES.filter((t) => !PLUMBING.has(t) && touches(q, t));
        if (!tables.length || /^INSERT/i.test(q.trim()) && args.includes(orgB)) continue;
        if (!args.includes(orgB)) stray.push(`[${tables.join(',')}] ${q.replace(/\s+/g, ' ').slice(0, 120)}  args=${JSON.stringify(args).slice(0, 80)}`);
    }
    assert.deepEqual([...new Set(stray)], [], 'a statement on a tenant table ran without B\'s organisation id bound to it');
    for (const arg of log.flatMap((l) => l.args)) assert.notEqual(arg, ids.orgA, 'a statement was bound to A\'s organisation id while B was signed in');

    const foreign = REPORTS.touched.filter((k) => !k.startsWith(`${orgB}/`) && k !== 'health_check' && !k.startsWith('backups/'));
    assert.deepEqual([...new Set(foreign)], [], 'object storage was asked for a key outside B\'s own area');
});

// ---- the helper ----

test('tenant helper: the organisation comes from the session, storage keys stay inside it, and hostile keys are refused', () => {
    const data = { auth: { org: { id: 'org-123' } } };
    assert.equal(getTenantId(data), 'org-123');
    for (const bad of [undefined, null, {}, { auth: {} }, { auth: { org: {} } }, { auth: { org: { id: '' } } }, { auth: { org: { id: 5 } } }]) assert.throws(() => getTenantId(bad), TenantError);
    assert.equal(tenantKey(data, 'logos', 'c1'), 'org-123/logos/c1');
    for (const bad of [['..', 'x'], ['a/b'], ['a\\b'], [''], []]) assert.throws(() => tenantKey(data, ...bad), TenantError, JSON.stringify(bad));
    assert.ok(isTenantKey(data, 'org-123/logos/c1'));
    for (const bad of ['org-1234/x', 'org-123', 'org-123/', 'org-123/../org-999/x', 'org-123/%2e%2e/x', 'org-123/a%2Fb', 'org-123\\x', 'other/org-123/x', 'backups/2026-01-01/manifest.json', '', null, undefined, 42, 'org-123/' + 'a'.repeat(400)]) assert.ok(!isTenantKey(data, bad), String(bad).slice(0, 40));
});
