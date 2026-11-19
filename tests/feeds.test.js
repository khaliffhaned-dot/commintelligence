import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

// The feed-management endpoint. ids are passed as ?id=<id> (query param), like every other route —
// Cloudflare Pages file routing does not match /api/feeds/<id>, so a path segment would 404 in production.

test('feeds: an owner sees the seeded sources, including the East Malaysia, Chinese and Tamil ones', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Owner Co' });
    const { status, body } = await api(env, 'feeds', 'GET', { cookie: u.cookie });
    assert.equal(status, 200);
    assert.ok(body.feeds.length >= 20, 'the 0022/0023 seed is present');
    const names = body.feeds.map((f) => f.name);
    for (const n of ['Sarawak Tribune', 'Malaysiakini 中文', 'Makkal Osai']) assert.ok(names.includes(n), n);
});

test('feeds: an owner can add a source, and a bad or duplicate URL is refused', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Owner Co' });

    const add = await api(env, 'feeds', 'POST', { cookie: u.cookie, body: { name: 'The Star', url: 'https://www.thestar.com.my/feed', lang: 'en' } });
    assert.equal(add.status, 200);
    assert.ok(add.body.id);

    const dup = await api(env, 'feeds', 'POST', { cookie: u.cookie, body: { name: 'The Star again', url: 'https://www.thestar.com.my/feed' } });
    assert.equal(dup.status, 409, 'the unique URL constraint is surfaced, not a 500');

    const bad = await api(env, 'feeds', 'POST', { cookie: u.cookie, body: { name: 'No URL', url: 'not-a-url' } });
    assert.equal(bad.status, 400);

    const list = (await api(env, 'feeds', 'GET', { cookie: u.cookie })).body.feeds;
    assert.ok(list.some((f) => f.url === 'https://www.thestar.com.my/feed'));
});

test('feeds: toggle with ?id= flips active, and an explicit value is honoured', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Owner Co' });
    const { id } = (await api(env, 'feeds', 'POST', { cookie: u.cookie, body: { name: 'Toggle Me', url: 'https://toggle.test/feed' } })).body;

    const off = await api(env, 'feeds', 'PATCH', { cookie: u.cookie, qs: `?id=${id}`, body: { active: 0 } });
    assert.equal(off.status, 200);
    assert.equal(off.body.active, 0);

    const flip = await api(env, 'feeds', 'PATCH', { cookie: u.cookie, qs: `?id=${id}` }); // no body = flip
    assert.equal(flip.body.active, 1);

    const missing = await api(env, 'feeds', 'PATCH', { cookie: u.cookie, body: { active: 0 } }); // no id
    assert.equal(missing.status, 400);
});

test('feeds: delete with ?id= removes the source', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Owner Co' });
    const { id } = (await api(env, 'feeds', 'POST', { cookie: u.cookie, body: { name: 'Delete Me', url: 'https://delete.test/feed' } })).body;

    const del = await api(env, 'feeds', 'DELETE', { cookie: u.cookie, qs: `?id=${id}` });
    assert.equal(del.status, 200);
    assert.equal(del.body.deleted, 1);

    const gone = (await api(env, 'feeds', 'GET', { cookie: u.cookie })).body.feeds;
    assert.ok(!gone.some((f) => f.id === id));

    const noId = await api(env, 'feeds', 'DELETE', { cookie: u.cookie });
    assert.equal(noId.status, 400);
});
