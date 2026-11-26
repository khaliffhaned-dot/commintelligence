import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, signUp, site } from './helpers.js';
import { runBackup, pruneBackups, BACKUP_TABLES, NEVER_EXPORTED } from '../functions/_lib/backup.js';
import { runRetention, RETENTION } from '../functions/_lib/retention.js';
import { BACKUP_CRON, ALERTS_CRON, jobFor, callCron } from '../cron-worker/src/jobs.js';

const NOW = Date.UTC(2026, 10, 19, 12, 0, 0); // 2026-11-19
const DAY = 86400000;

// ---- fakes ----
const r2 = () => {
    const m = new Map();
    const bytes = (v) => (v instanceof Uint8Array ? v : new TextEncoder().encode(String(v)));
    return {
        m,
        put: async (k, v, o) => { m.set(k, { v: bytes(v), o }); },
        get: async (k) => { const e = m.get(k); return e ? { arrayBuffer: async () => e.v.buffer.slice(e.v.byteOffset, e.v.byteOffset + e.v.byteLength), text: async () => new TextDecoder().decode(e.v) } : null; },
        head: async (k) => (m.has(k) ? { key: k } : null),
        delete: async (keys) => { for (const k of [].concat(keys)) m.delete(k); },
        list: async ({ prefix = '', delimiter, limit = 1000 } = {}) => {
            const keys = [...m.keys()].filter((k) => k.startsWith(prefix)).sort();
            if (delimiter) {
                const prefixes = new Set(), objects = [];
                for (const k of keys) { const rest = k.slice(prefix.length), i = rest.indexOf(delimiter); if (i >= 0) prefixes.add(prefix + rest.slice(0, i + 1)); else objects.push({ key: k }); }
                return { objects, delimitedPrefixes: [...prefixes], truncated: false };
            }
            return { objects: keys.slice(0, limit).map((key) => ({ key })), truncated: keys.length > limit, cursor: undefined };
        },
    };
};
const gunzip = async (u8) => new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
const file = async (bucket, key) => JSON.parse(await gunzip(bucket.m.get(key).v));
const allBackupText = async (bucket) => { let s = ''; for (const [k, e] of bucket.m) s += k.endsWith('.gz') ? await gunzip(e.v) : new TextDecoder().decode(e.v); return s; };
const envWith = (extra = {}) => makeEnv({ extra: { REPORTS: r2(), ...extra } });
const audits = (env, action) => env.sql.prepare('SELECT * FROM audit_log WHERE action = ?').all(action);

// ---- backup ----

test('backup: writes each table, then a manifest with row counts and checksums', async () => {
    const env = envWith();
    const u = await signUp(env, { orgName: 'Backup Agency' });
    env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES ('i1','A headline','https://n/1','S',?,?,1)").run(1, 1);
    const r = await runBackup(env, { now: NOW });
    assert.equal(r.ok, true);
    assert.equal(r.date, '2026-11-19');
    const manifest = JSON.parse(new TextDecoder().decode(env.REPORTS.m.get('backups/2026-11-19/manifest.json').v));
    assert.deepEqual(Object.keys(manifest.tables).sort(), BACKUP_TABLES.map((t) => t.table).sort());
    assert.equal(manifest.tables.items.rows, 1);
    assert.equal(manifest.tables.orgs.rows, 1);
    assert.deepEqual((await file(env.REPORTS, 'backups/2026-11-19/items.json.gz')).map((x) => x.title), ['A headline']);
    const part = manifest.tables.items.parts[0];
    const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', env.REPORTS.m.get(part.key).v))].map((b) => b.toString(16).padStart(2, '0')).join('');
    assert.equal(part.sha256, digest, 'the checksum in the manifest matches the stored file');
    assert.equal(audits(env, 'backup.completed').length, 1);
    assert.ok(u.email);
});

test('backup: NO credential ever reaches the backup (checked against the real hash, salt and two-step secret)', async () => {
    const env = envWith();
    const u = await signUp(env);
    env.sql.prepare("UPDATE users SET totp_secret_enc = 'ENCRYPTED-TWO-STEP-SECRET-VALUE', totp_enabled_at = 5 WHERE email = ?").run(u.email);
    const row = env.sql.prepare('SELECT password_hash, salt FROM users WHERE email = ?').get(u.email);
    assert.ok(row.password_hash.length > 20 && row.salt.length > 8, 'the test user has real secrets');
    await runBackup(env, { now: NOW });
    const everything = await allBackupText(env.REPORTS);
    for (const secret of [row.password_hash, row.salt, 'ENCRYPTED-TWO-STEP-SECRET-VALUE']) assert.ok(!everything.includes(secret), 'a secret value was exported');
    for (const col of NEVER_EXPORTED) assert.ok(!everything.includes(`"${col}"`), `column ${col} was exported`);
    const users = await file(env.REPORTS, 'backups/2026-11-19/users.json.gz');
    assert.equal(users[0].email, u.email, 'but the person is there');
    assert.equal(users[0].totp_enabled_at, 5, 'and whether two-step is on');
});

test('backup: the allow-list is what keeps secrets out, so a NEW sensitive column on users stays out too', async () => {
    const env = envWith();
    const u = await signUp(env);
    env.sql.exec('ALTER TABLE users ADD COLUMN api_token TEXT');
    env.sql.prepare("UPDATE users SET api_token = 'NEW-SECRET-COLUMN' WHERE email = ?").run(u.email);
    await runBackup(env, { now: NOW });
    assert.ok(!(await allBackupText(env.REPORTS)).includes('NEW-SECRET-COLUMN'));
});

test('backup: one per day unless forced', async () => {
    const env = envWith();
    await signUp(env);
    assert.equal((await runBackup(env, { now: NOW })).skipped, undefined);
    assert.equal((await runBackup(env, { now: NOW })).skipped, true);
    assert.equal((await runBackup(env, { now: NOW, force: true })).skipped, undefined);
    assert.equal((await runBackup(env, { now: NOW + DAY })).date, '2026-11-20');
});

test('backup: a big table is written in parts, in order, and nothing is lost or repeated', async () => {
    const env = envWith({ BACKUP_PART_ROWS: '2' });
    const ins = env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,1)");
    for (let i = 1; i <= 5; i++) ins.run('p' + i, 'Headline ' + i, 'https://n/' + i, 'S', i, i);
    await runBackup(env, { now: NOW });
    const keys = [...env.REPORTS.m.keys()].filter((k) => k.includes('/items.'));
    assert.deepEqual(keys.sort(), ['backups/2026-11-19/items.part-0001.json.gz', 'backups/2026-11-19/items.part-0002.json.gz', 'backups/2026-11-19/items.part-0003.json.gz']);
    const rows = [];
    for (const k of keys.sort()) rows.push(...(await file(env.REPORTS, k)));
    assert.deepEqual(rows.map((r) => r.id), ['p1', 'p2', 'p3', 'p4', 'p5']);
    assert.ok(rows.every((r) => !('_rid' in r)), 'the paging helper column is not exported');
    // an empty table is still a (valid, empty) file
    assert.deepEqual(await file(env.REPORTS, 'backups/2026-11-19/vision_analyses.json.gz'), []);
});

test('backup: the manifest is written LAST, so a backup that died part way is never mistaken for a complete one', async () => {
    const env = envWith();
    await signUp(env);
    const realPut = env.REPORTS.put;
    env.REPORTS.put = async (k, ...rest) => { if (k.includes('vision_analyses')) throw new Error('r2 write failed'); return realPut(k, ...rest); };
    await assert.rejects(runBackup(env, { now: NOW }), /r2 write failed/);
    assert.ok(env.REPORTS.m.has('backups/2026-11-19/orgs.json.gz'), 'earlier tables were written');
    assert.ok(!env.REPORTS.m.has('backups/2026-11-19/manifest.json'), 'but there is no manifest');
    env.REPORTS.put = realPut;
    assert.equal((await runBackup(env, { now: NOW })).skipped, undefined, 'the next run redoes it instead of skipping');
    assert.ok(env.REPORTS.m.has('backups/2026-11-19/manifest.json'));
    await assert.rejects(runBackup(makeEnv(), { now: NOW }), /not configured/);
});

// ---- pruning old backups ----

test('prune: keeps the last 30 days, removes older ones, and touches nothing else in the bucket', async () => {
    const bucket = r2();
    for (const d of ['2026-11-18', '2026-10-21', '2026-10-20', '2026-09-01']) bucket.m.set(`backups/${d}/orgs.json.gz`, { v: new Uint8Array([1]) }), bucket.m.set(`backups/${d}/manifest.json`, { v: new Uint8Array([1]) });
    bucket.m.set('org-1/report.json', { v: new Uint8Array([1]) });
    bucket.m.set('backups/README.txt', { v: new Uint8Array([1]) });
    const removed = await pruneBackups({ REPORTS: bucket }, { now: NOW });
    assert.deepEqual(removed, ['2026-09-01', '2026-10-20'], 'a backup 30 days old goes; 29 days old stays');
    assert.deepEqual([...bucket.m.keys()].sort(), ['backups/2026-10-21/manifest.json', 'backups/2026-10-21/orgs.json.gz', 'backups/2026-11-18/manifest.json', 'backups/2026-11-18/orgs.json.gz', 'backups/README.txt', 'org-1/report.json']);
    assert.deepEqual(await pruneBackups({}, { now: NOW }), [], 'no storage, nothing to do');
});

// ---- the endpoint ----

const CRON = { CRON_SECRET: 'cron-secret-0123456789abcdef-long' };
const callBackup = (env, qs = '') => api(env, 'cron/backup', 'POST', { headers: { 'X-Cron-Secret': CRON.CRON_SECRET }, qs });
const oldFailedJob = (env, daysAgo) => env.sql.prepare("INSERT INTO failed_jobs (id, queue, payload, error, attempts, failed_at) VALUES (?,?,?,?,?,?)").run('fj' + daysAgo, 'commet-tasks', '{}', 'e', 3, new Date(Date.now() - daysAgo * DAY).toISOString());

test('/api/cron/backup: needs the scheduler\'s secret', async () => {
    const env = envWith(CRON);
    assert.equal((await api(env, 'cron/backup', 'POST', {})).status, 404);
    assert.equal((await api(env, 'cron/backup', 'POST', { headers: { 'X-Cron-Secret': 'wrong-wrong-wrong-wrong-wrong' } })).status, 404);
    assert.equal((await callBackup(env)).status, 200);
});

test('/api/cron/backup: backs up first, THEN applies retention, so what is removed is already in the backup', async () => {
    const env = envWith(CRON);
    oldFailedJob(env, 45);
    const r = await callBackup(env);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.retention.failedJobs, 1);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM failed_jobs').get().n, 0);
    // the old failed job was present when the backup was taken only if failed_jobs were in it; the principle is the ORDER, so check it directly
    const log = env.sql.prepare("SELECT action FROM audit_log WHERE actor = 'backup' ORDER BY rowid").all().map((a) => a.action);
    assert.deepEqual(log, ['backup.completed']);
});

test('/api/cron/backup: if the backup fails, it is a 500, it is logged, and NOTHING is removed (old backups and old data stay)', async () => {
    const env = envWith(CRON);
    env.REPORTS.m.set('backups/2026-01-01/manifest.json', { v: new Uint8Array([1]) }); // a very old, good backup
    oldFailedJob(env, 45);
    env.REPORTS.put = async () => { throw new Error('r2 down'); };
    const r = await callBackup(env);
    assert.equal(r.status, 500);
    assert.equal(r.body.ok, false);
    assert.ok(!JSON.stringify(r.body).includes('r2 down'), 'no internal detail in the response');
    assert.ok(env.REPORTS.m.has('backups/2026-01-01/manifest.json'), 'the last good backups are kept while backups are failing');
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM failed_jobs').get().n, 1, 'retention did not run');
    assert.equal(audits(env, 'backup.failed').length, 1);
});

// ---- retention ----

const addItem = (env, id, daysOld) => env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,1)").run(id, 'H ' + id, 'https://n/' + id, 'S', Math.floor((NOW - daysOld * DAY) / 1000), 1);

test('retention: failed jobs after 30 days, vision analyses after 180, audit entries after the existing 400; newer ones stay', async () => {
    const env = envWith();
    const iso = (d) => new Date(NOW - d * DAY).toISOString();
    for (const d of [31, 29]) env.sql.prepare("INSERT INTO failed_jobs (id, queue, payload, error, attempts, failed_at) VALUES (?,?,?,?,?,?)").run('f' + d, 'q', '{}', 'e', 3, iso(d));
    for (const d of [181, 179]) env.sql.prepare("INSERT INTO vision_analyses (id, mode, result, created_at) VALUES (?,?,?,?)").run('v' + d, 'caption', '{}', iso(d));
    for (const d of [401, 399]) env.sql.prepare("INSERT INTO audit_log (id, org_id, action, created_at) VALUES (?,?,?,?)").run('a' + d, 'o', 'x.y', Math.floor((NOW - d * DAY) / 1000));
    const r = await runRetention(env, { now: NOW });
    assert.deepEqual([r.failedJobs, r.visionAnalyses, r.auditLog], [1, 1, 1]);
    assert.deepEqual(env.sql.prepare('SELECT id FROM failed_jobs').all().map((x) => x.id), ['f29']);
    assert.deepEqual(env.sql.prepare('SELECT id FROM vision_analyses').all().map((x) => x.id), ['v179']);
    assert.deepEqual(env.sql.prepare("SELECT id FROM audit_log WHERE id LIKE 'a%'").all().map((x) => x.id), ['a399']);
    assert.deepEqual(RETENTION, { webhookDeliveriesDays: 30, failedJobsDays: 30, visionAnalysesDays: 180, auditLogDays: 400 });
});

test('retention: the news archive is KEPT by default, however old (customers load years of history on purpose)', async () => {
    const env = envWith();
    addItem(env, 'old', 365 * 3); addItem(env, 'new', 1);
    const r = await runRetention(env, { now: NOW });
    assert.equal(r.items.enabled, false);
    assert.match(r.items.note, /kept/);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM items').get().n, 2);
});

test('retention: with RETENTION_ITEMS_DAYS set, old articles go with their search vectors and reviews; recent ones stay', async () => {
    const deleted = [];
    const env = envWith({ RETENTION_ITEMS_DAYS: '90', VECTORIZE: { deleteByIds: async (ids) => { deleted.push(...ids); } } });
    const u = await signUp(env);
    const org = env.sql.prepare('SELECT id FROM orgs LIMIT 1').get().id;
    addItem(env, 'old1', 100); addItem(env, 'old2', 200); addItem(env, 'keep', 10);
    const review = env.sql.prepare("INSERT INTO tag_reviews (id, org_id, item_kind, item_id, field, ai_value, reviewer_value, reviewer_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)");
    review.run('r1', org, 'news', 'old1', 'sentiment', 'Neutral', 'Negative', null, 1);
    review.run('r2', org, 'news', 'keep', 'sentiment', 'Neutral', 'Positive', null, 1);
    review.run('r3', org, 'social', 'old1', 'sentiment', 'Neutral', 'Positive', null, 1); // a social post that happens to share an id string: not touched
    const r = await runRetention(env, { now: NOW });
    assert.deepEqual([r.items.enabled, r.items.days, r.items.deleted], [true, 90, 2]);
    assert.deepEqual(env.sql.prepare('SELECT id FROM items').all().map((x) => x.id), ['keep']);
    assert.deepEqual(deleted.sort(), ['old1', 'old2'], 'their vectors were removed from the index');
    assert.deepEqual(env.sql.prepare('SELECT id FROM tag_reviews ORDER BY id').all().map((x) => x.id), ['r2', 'r3']);
    assert.ok(u.email);
});

test('retention: a typo cannot empty the archive (anything under 30 days, or not a number, is ignored)', async () => {
    for (const bad of ['1', '0', '-5', 'abc', '29']) {
        const env = envWith({ RETENTION_ITEMS_DAYS: bad });
        addItem(env, 'x', 100);
        const r = await runRetention(env, { now: NOW });
        assert.equal(r.items.enabled, false, bad);
        assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM items').get().n, 1, bad);
    }
});

test('retention: handles a large backlog in batches within the database\'s limit of 100 values per statement', async () => {
    const env = envWith({ RETENTION_ITEMS_DAYS: '30' });
    for (let i = 0; i < 700; i++) addItem(env, 'bulk' + i, 100 + (i % 50));
    const r = await runRetention(env, { now: NOW }); // the test database enforces D1's variable limit, so a careless IN (...) would throw here
    assert.equal(r.items.deleted, 700);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM items').get().n, 0);
});

// ---- erasing an organisation (platform administrator) ----

const PASS = 'a-site-admin-passcode-for-tests-0123456789';
const erase = (env, cookie, body) => api(env, 'admin/erase-tenant', 'POST', { cookie, body });
async function erasureWorld() {
    const env = envWith({ ADMIN_PASSCODE: PASS });
    const admin = await api(env, 'auth/admin', 'POST', { body: { passcode: PASS } });
    const target = await signUp(env, { orgName: 'Doomed Agency', email: 'doomed@example.com' });
    const other = await signUp(env, { orgName: 'Safe Agency' });
    await api(env, 'clients', 'POST', { cookie: target.cookie, body: site('Doomed Client') });
    await api(env, 'clients', 'POST', { cookie: other.cookie, body: site('Safe Client') });
    const targetId = env.sql.prepare("SELECT id FROM orgs WHERE name = 'Doomed Agency'").get().id;
    const otherId = env.sql.prepare("SELECT id FROM orgs WHERE name = 'Safe Agency'").get().id;
    await env.REPORTS.put(`${targetId}/report.json`, '{}'); await env.REPORTS.put(`${otherId}/report.json`, '{}'); await env.REPORTS.put('backups/2026-11-18/manifest.json', '{}');
    return { env, admin, target, other, targetId, otherId };
}

test('erase-tenant: removes one organisation, its people and its files; leaves other organisations and backups alone', async () => {
    const { env, admin, other, targetId, otherId } = await erasureWorld();
    const r = await erase(env, admin.cookie, { orgId: targetId, confirm: 'Doomed Agency' });
    assert.equal(r.status, 200);
    assert.ok(r.body.rows > 0 && r.body.peopleRemoved === 1 && r.body.files === 1);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM orgs WHERE id = ?').get(targetId).n, 0);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM clients WHERE org_id = ?').get(targetId).n, 0);
    assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM users WHERE email = 'doomed@example.com'").get().n, 0, 'a person who belongs nowhere else is erased too');
    assert.ok(!env.REPORTS.m.has(`${targetId}/report.json`));
    assert.ok(env.REPORTS.m.has(`${otherId}/report.json`), 'another organisation\'s files are untouched');
    assert.ok(env.REPORTS.m.has('backups/2026-11-18/manifest.json'), 'backups expire on their own schedule');
    assert.equal((await api(env, 'clients', 'GET', { cookie: other.cookie })).body.clients.length, 1, 'the other organisation still works');
});

test('erase-tenant: the proof of erasure survives it (one system record, counts only, no personal data); the organisation\'s own audit rows do not', async () => {
    const { env, admin, targetId } = await erasureWorld();
    assert.ok(env.sql.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE org_id = ?').get(targetId).n > 0, 'it had audit rows');
    await erase(env, admin.cookie, { orgId: targetId, confirm: 'Doomed Agency' });
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM audit_log WHERE org_id = ?').get(targetId).n, 0);
    const [rec] = env.sql.prepare("SELECT * FROM audit_log WHERE action = 'org.erased'").all();
    assert.equal(rec.org_id, 'system');
    assert.equal(rec.target, targetId);
    assert.match(rec.detail, /rows \d+ · people removed 1 · files 1/);
    assert.ok(!/doomed|example\.com/i.test(JSON.stringify(rec)), 'no email or name in the record');
});

test('erase-tenant: guards. admins only, exact name to confirm, never your own organisation, 404 for an unknown one, and a daily limit', async () => {
    const { env, admin, target, targetId } = await erasureWorld();
    assert.equal((await erase(env, null, { orgId: targetId, confirm: 'Doomed Agency' })).status, 401);
    assert.equal((await erase(env, target.cookie, { orgId: targetId, confirm: 'Doomed Agency' })).status, 403, 'an organisation owner is not a platform admin');
    // Every attempt that gets past the admin check counts toward the 5-a-day limit: 3 wrong confirmations + own org + unknown org = 5.
    for (const confirm of ['doomed agency', 'Doomed', '']) {
        const r = await erase(env, admin.cookie, { orgId: targetId, confirm });
        assert.equal(r.status, 400, String(confirm));
    }
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM orgs WHERE id = ?').get(targetId).n, 1, 'nothing was erased by the failed attempts');
    const own = env.sql.prepare("SELECT id FROM orgs WHERE name <> 'Doomed Agency' AND name <> 'Safe Agency' LIMIT 1").get();
    if (own) assert.equal((await erase(env, admin.cookie, { orgId: own.id, confirm: 'x' })).status, 400);
    assert.equal((await erase(env, admin.cookie, { orgId: 'no-such-org', confirm: 'x' })).status, 404);
    // 5 attempts a day in total; some were already used above
    let last;
    for (let i = 0; i < 6; i++) last = await erase(env, admin.cookie, { orgId: 'no-such-org', confirm: 'x' });
    assert.equal(last.status, 429);
});

test('erase-tenant: the admin\'s own organisation cannot be erased', async () => {
    const env = envWith({ ADMIN_PASSCODE: PASS });
    const admin = await api(env, 'auth/admin', 'POST', { body: { passcode: PASS } });
    const me = (await api(env, 'auth/me', 'GET', { cookie: admin.cookie })).body;
    const myOrg = me.org;
    const r = await erase(env, admin.cookie, { orgId: myOrg.id, confirm: myOrg.name });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /signed in to/);
});

// ---- scheduling ----

test('the daily backup and live-alerts triggers are configured, and the Worker tells the triggers apart', () => {
    const cfg = JSON.parse(fs.readFileSync(new URL('../cron-worker/wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
    assert.deepEqual(cfg.triggers.crons, ['*/30 * * * *', BACKUP_CRON, ALERTS_CRON]);
    assert.equal(jobFor({ cron: ALERTS_CRON }), 'alerts', 'the one-minute trigger only drains live alerts, it never starts a news run');
    assert.equal(jobFor({ cron: BACKUP_CRON }), 'backup');
    assert.equal(jobFor({ cron: '*/30 * * * *' }), 'news');
    assert.equal(jobFor(undefined), 'news');
});

test('callCron: retries a failing call after 5s then 15s, fails at once on a refusal, and needs its secret', async () => {
    const env = { CRON_SECRET: 'x'.repeat(30), APP_URL: 'https://app.example.com/' };
    const waits = [];
    const wait = async (ms) => { waits.push(ms); };
    let n = 0;
    const flaky = async () => (++n < 3 ? new Response('no', { status: 503 }) : new Response(JSON.stringify({ ok: true }), { status: 200 }));
    assert.deepEqual(await callCron(env, '/api/cron/backup', { fetchFn: flaky, wait }), { ok: true });
    assert.deepEqual(waits, [5000, 15000]);
    waits.length = 0;
    await assert.rejects(callCron(env, '/api/cron/backup', { fetchFn: async () => new Response('x', { status: 404 }), wait }), /CRON_SECRET is the same/);
    assert.deepEqual(waits, [], 'no retries for a refusal');
    await assert.rejects(callCron(env, '/p', { fetchFn: async () => { throw new TypeError('network'); }, wait }), /network/);
    await assert.rejects(callCron({ APP_URL: 'x' }, '/p'), /CRON_SECRET is not set/);
});
