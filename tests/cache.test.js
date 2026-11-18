import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

const fakeKv = () => { const m = new Map(); return { m, get: async (k, t) => (m.has(k) ? (t === 'json' ? JSON.parse(m.get(k)) : m.get(k)) : null), put: async (k, v) => { m.set(k, v); } }; };
const countItemQueries = (env) => {
    const n = { items: 0 };
    const prepare = env.DB.prepare;
    env.DB.prepare = (q) => { if (/FROM items/i.test(q)) n.items++; return prepare(q); };
    return n;
};

test('shared dashboard numbers are cached briefly, refreshed by a new pull, and objectives stay per organisation', async () => {
    const env = makeEnv({ extra: { CACHE: fakeKv() } });
    const a = await signUp(env, { email: 'a@example.com', orgName: 'Agency A' });
    const b = await signUp(env, { email: 'b@example.com', orgName: 'Agency B' });
    const now = Math.floor(Date.now() / 1000);
    env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified, sentiment, sector) VALUES (?,?,?,?,?,?,1,?,?)').run('i1', 'Story one', 'https://x.test/1', 'S', now - 60, now, 'Positive', 'Banking & Finance');
    env.sql.prepare("INSERT INTO meta (key, value) VALUES ('last_pull', ?)").run(String(now));
    const q = countItemQueries(env);

    const first = (await api(env, 'overview', 'GET', { cookie: a.cookie })).body;
    const afterFirst = q.items;
    assert.ok(afterFirst > 0);
    const second = (await api(env, 'overview', 'GET', { cookie: b.cookie })).body;
    assert.equal(q.items, afterFirst, 'the second organisation is served from the cache: no news queries');
    assert.equal(second.articles24h, first.articles24h);

    // a new pull changes the key, so fresh data appears immediately
    env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,1)').run('i2', 'Story two', 'https://x.test/2', 'S', now - 30, now);
    env.sql.prepare("UPDATE meta SET value = ? WHERE key = 'last_pull'").run(String(now + 1));
    assert.equal((await api(env, 'overview', 'GET', { cookie: a.cookie })).body.articles24h, first.articles24h + 1);

    // organisation-specific data is not shared: only A has an objective
    const made = await api(env, 'objectives', 'POST', { cookie: a.cookie, body: { name: 'Coverage', metric: 'volume', comparator: 'atleast', target: 1, days: 7 } });
    assert.ok(made.status === 200 || made.status === 201, 'objective created: ' + JSON.stringify(made.body));
    assert.equal((await api(env, 'overview', 'GET', { cookie: a.cookie })).body.objectives.total, 1);
    assert.equal((await api(env, 'overview', 'GET', { cookie: b.cookie })).body.objectives.total, 0, 'B never sees A\'s objectives through the cache');
});

test('without a KV binding, or when KV fails, the screens still work', async () => {
    const plain = makeEnv();
    const u = await signUp(plain);
    assert.equal((await api(plain, 'sectors', 'GET', { cookie: u.cookie })).status, 200);
    const broken = makeEnv({ extra: { CACHE: { get: async () => { throw new Error('kv down'); }, put: async () => { throw new Error('kv down'); } } } });
    const v = await signUp(broken);
    for (const r of ['overview', 'sectors', 'regions']) assert.equal((await api(broken, r, 'GET', { cookie: v.cookie })).status, 200, r);
});
