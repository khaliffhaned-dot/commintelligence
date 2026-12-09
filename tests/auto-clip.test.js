import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, signUp, site } from './helpers.js';

const NOW = Math.floor(Date.now() / 1000);
const SECRET = 's'.repeat(40);
const H = { 'X-Cron-Secret': SECRET };
let n = 0;
const seed = (env, rows) => { const ins = env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment) VALUES (?,?,?,?,?,?,?,?,?)'); for (const r of rows) { n++; ins.run('a' + n, r.title, r.url || 'https://news.my/' + n, 'The Edge', r.at ?? NOW - 3600, NOW, 'f', 1, r.sentiment ?? null); } };

test('auto-clip: a new story that names a client is saved to Clippings by itself, once, with the AI tag labelled as the AI\'s', async () => {
    const env = makeEnv({ extra: { CRON_SECRET: SECRET } }); const u = await signUp(env, { orgName: 'Auto Agency' });
    const id = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') })).body.id;
    seed(env, [{ title: 'Maybank posts record profit', sentiment: 'Positive', url: 'https://news.my/m1' }, { title: 'Unrelated weather story' }, { title: 'Maybank old story', at: NOW - 40 * 86400 }]);
    assert.equal((await api(env, 'cron/auto-clip', 'POST')).status, 404, 'needs the cron secret');
    const r = await api(env, 'cron/auto-clip', 'POST', { headers: H });
    assert.equal(r.status, 200); assert.equal(r.body.clipped, 1);
    const list = await api(env, 'clippings', 'GET', { cookie: u.cookie, qs: `?clientId=${id}` });
    assert.equal(list.body.clippings.length, 1);
    const c = list.body.clippings[0];
    assert.deepEqual([c.title, c.kind, c.outlet, c.sentiment, c.createdByName, c.url], ['Maybank posts record profit', 'web', 'The Edge', 'Positive', 'Auto-clip', 'https://news.my/m1']);
    const again = await api(env, 'cron/auto-clip', 'POST', { headers: H });
    assert.equal(again.body.clipped, 0, 'running again adds nothing'); assert.equal((await api(env, 'clippings', 'GET', { cookie: u.cookie })).body.clippings.length, 1);
});

test('auto-clip: each organisation gets only its own clients\' clippings, and an archived client gets none', async () => {
    const env = makeEnv({ extra: { CRON_SECRET: SECRET } });
    const a = await signUp(env, { orgName: 'Agency One' }), b = await signUp(env, { orgName: 'Agency Two' });
    await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Petronas') });
    const gone = (await api(env, 'clients', 'POST', { cookie: b.cookie, body: site('Sime Darby') })).body.id;
    env.sql.prepare('UPDATE clients SET archived_at = ? WHERE id = ?').run(NOW, gone);
    seed(env, [{ title: 'Petronas and Sime Darby sign deal' }]);
    await api(env, 'cron/auto-clip', 'POST', { headers: H });
    assert.equal((await api(env, 'clippings', 'GET', { cookie: a.cookie })).body.clippings.length, 1);
    assert.equal((await api(env, 'clippings', 'GET', { cookie: b.cookie })).body.clippings.length, 0);
});

test('auto-clip: wired to run hourly from the cron Worker, and the screen says which clips were saved automatically', () => {
    const w = fs.readFileSync(new URL('../cron-worker/src/index.js', import.meta.url), 'utf8');
    assert.ok(w.includes('/api/cron/auto-clip') && w.includes('getUTCMinutes() < 5'));
    const v = fs.readFileSync(new URL('../clippings-view.ts', import.meta.url), 'utf8');
    assert.ok(v.includes('Saved automatically') && v.includes('AI estimate'));
});
