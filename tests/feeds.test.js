import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

// The feed-management endpoint. The feeds table is SHARED, platform-wide configuration (what it lists is what every organisation's monitor
// collects), so only the platform administrator manages it: an organisation owner must not be able to change sources for other customers.
// ids are passed as ?id=<id> (query param), like every other route: Cloudflare Pages file routing does not match /api/feeds/<id>.
const PASS = 'a-site-admin-passcode-for-tests-0123456789';
async function world() {
    const env = makeEnv({ extra: { ADMIN_PASSCODE: PASS } });
    const admin = await api(env, 'auth/admin', 'POST', { body: { passcode: PASS } });
    const owner = await signUp(env, { orgName: 'Customer Agency' }); // an organisation owner: NOT a platform administrator
    return { env, admin: admin.cookie, owner: owner.cookie };
}
const feedCount = (env) => env.sql.prepare('SELECT COUNT(*) AS n FROM feeds').get().n;

test('feeds: the platform administrator sees the seeded sources, including the East Malaysia, Chinese and Tamil ones', async () => {
    const { env, admin } = await world();
    const { status, body } = await api(env, 'feeds', 'GET', { cookie: admin });
    assert.equal(status, 200);
    assert.ok(body.feeds.length >= 20, 'the 0022/0023 seed is present');
    const names = body.feeds.map((f) => f.name);
    for (const n of ['Sarawak Tribune', 'Malaysiakini 中文', 'Makkal Osai']) assert.ok(names.includes(n), n);
});

test('feeds: an organisation owner cannot see or change the shared sources, by any method', async () => {
    const { env, owner } = await world();
    const before = feedCount(env);
    const anId = env.sql.prepare('SELECT id FROM feeds LIMIT 1').get().id;
    assert.equal((await api(env, 'feeds', 'GET', { cookie: owner })).status, 403);
    assert.equal((await api(env, 'feeds', 'POST', { cookie: owner, body: { name: 'Mine', url: 'https://mine.example.com/feed' } })).status, 403);
    assert.equal((await api(env, 'feeds', 'PATCH', { cookie: owner, qs: `?id=${anId}`, body: { active: 0 } })).status, 403);
    assert.equal((await api(env, 'feeds', 'DELETE', { cookie: owner, qs: `?id=${anId}` })).status, 403);
    assert.equal(feedCount(env), before, 'nothing was added or removed');
    assert.equal(env.sql.prepare('SELECT active FROM feeds WHERE id = ?').get(anId).active, 1, 'and nothing was switched off');
    assert.equal((await api(env, 'feeds', 'GET', {})).status, 401, 'signed out is refused too');
});

test('feeds: the administrator can add a source, and a bad or duplicate address is refused', async () => {
    const { env, admin } = await world();
    const add = await api(env, 'feeds', 'POST', { cookie: admin, body: { name: 'The Star', url: 'https://www.thestar.com.my/feed', lang: 'en' } });
    assert.equal(add.status, 200);
    assert.ok(add.body.id);
    assert.equal((await api(env, 'feeds', 'POST', { cookie: admin, body: { name: 'The Star again', url: 'https://www.thestar.com.my/feed' } })).status, 409, 'the unique URL constraint is surfaced, not a 500');
    assert.equal((await api(env, 'feeds', 'POST', { cookie: admin, body: { name: 'No URL', url: 'not-a-url' } })).status, 400);
    assert.ok((await api(env, 'feeds', 'GET', { cookie: admin })).body.feeds.some((f) => f.url === 'https://www.thestar.com.my/feed'));
});

test('feeds: an address the server would fetch must be a public web address (no internal hosts, credentials, odd ports or other schemes)', async () => {
    const { env, admin } = await world();
    for (const url of ['http://localhost/feed', 'http://127.0.0.1/feed', 'http://169.254.169.254/latest/meta-data', 'http://10.0.0.5/rss', 'https://user:pass@example.com/feed', 'https://example.com:8080/feed', 'ftp://example.com/feed', 'file:///etc/passwd', 'javascript:alert(1)', 'https://intranet/feed', 'https://printer.local/feed', 'https://' + 'a'.repeat(520) + '.com/f']) {
        const r = await api(env, 'feeds', 'POST', { cookie: admin, body: { name: 'Bad', url } });
        assert.equal(r.status, 400, url.slice(0, 60));
    }
    assert.equal((await api(env, 'feeds', 'POST', { cookie: admin, body: { name: 'Fine', url: 'https://news.example.com/rss?format=xml' } })).status, 200, 'a normal feed address with a query string is fine');
});

test('feeds: toggle with ?id= flips active, and an explicit value is honoured', async () => {
    const { env, admin } = await world();
    const { id } = (await api(env, 'feeds', 'POST', { cookie: admin, body: { name: 'Toggle Me', url: 'https://toggle.test.example.com/feed' } })).body;

    const off = await api(env, 'feeds', 'PATCH', { cookie: admin, qs: `?id=${id}`, body: { active: 0 } });
    assert.equal(off.status, 200);
    assert.equal(off.body.active, 0);

    const flip = await api(env, 'feeds', 'PATCH', { cookie: admin, qs: `?id=${id}` }); // no body = flip
    assert.equal(flip.body.active, 1);

    const missing = await api(env, 'feeds', 'PATCH', { cookie: admin, body: { active: 0 } }); // no id
    assert.equal(missing.status, 400);
});

test('feeds: delete with ?id= removes the source', async () => {
    const { env, admin } = await world();
    const { id } = (await api(env, 'feeds', 'POST', { cookie: admin, body: { name: 'Delete Me', url: 'https://delete.test.example.com/feed' } })).body;

    const del = await api(env, 'feeds', 'DELETE', { cookie: admin, qs: `?id=${id}` });
    assert.equal(del.status, 200);
    assert.equal(del.body.deleted, 1);

    const gone = (await api(env, 'feeds', 'GET', { cookie: admin })).body.feeds;
    assert.ok(!gone.some((f) => f.id === id));

    const noId = await api(env, 'feeds', 'DELETE', { cookie: admin });
    assert.equal(noId.status, 400);
});

test('feeds: changes are written to the audit log', async () => {
    const { env, admin } = await world();
    const { id } = (await api(env, 'feeds', 'POST', { cookie: admin, body: { name: 'Audited', url: 'https://audited.example.com/feed' } })).body;
    await api(env, 'feeds', 'PATCH', { cookie: admin, qs: `?id=${id}`, body: { active: 0 } });
    await api(env, 'feeds', 'DELETE', { cookie: admin, qs: `?id=${id}` });
    const actions = env.sql.prepare("SELECT action FROM audit_log WHERE action LIKE 'feeds.%' ORDER BY rowid").all().map((a) => a.action);
    assert.deepEqual(actions, ['feeds.add', 'feeds.toggle', 'feeds.delete']);
});
