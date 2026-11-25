import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, load } from './helpers.js';
import { slugify, paragraphs } from '../functions/_lib/newsroom.js';

const pub = async (env, path) => {
    const mod = await load('functions/n/[[path]].js');
    const res = await mod.onRequestGet({ request: new Request('https://app.example.com/n/' + path), env, params: { path: path.split('/') } });
    return { status: res.status, html: await res.text(), cache: res.headers.get('Cache-Control') };
};

async function team(env) { return { owner: await signUp(env, { orgName: 'Alpha Comms' }) }; }

test('newsroom: only an owner sets the address; it must be a clean, free slug', async () => {
    const env = makeEnv();
    const { owner } = await team(env);
    assert.equal((await api(env, 'newsroom', 'PUT', { cookie: owner.cookie, body: { slug: 'Bad Slug!', name: 'Alpha' } })).status, 400);
    assert.equal((await api(env, 'newsroom', 'PUT', { cookie: owner.cookie, body: { slug: 'admin', name: 'Alpha' } })).status, 400, 'reserved');
    assert.equal((await api(env, 'newsroom', 'PUT', { cookie: owner.cookie, body: { slug: 'alpha-comms', name: 'Alpha Comms', contactEmail: 'press@alpha.my' } })).status, 200);
    const other = await signUp(env, { orgName: 'Beta' });
    assert.equal((await api(env, 'newsroom', 'PUT', { cookie: other.cookie, body: { slug: 'alpha-comms', name: 'Beta' } })).status, 409, 'taken by another organisation');
});

test('newsroom: a draft is private; it is public only after an owner publishes it, and unpublishing hides it again', async () => {
    const env = makeEnv();
    const { owner } = await team(env);
    await api(env, 'newsroom', 'PUT', { cookie: owner.cookie, body: { slug: 'alpha', name: 'Alpha' } });
    const made = await api(env, 'newsroom', 'POST', { cookie: owner.cookie, body: { title: 'Alpha opens a Penang office', summary: 'New office.', body: 'First paragraph.\n\nSecond <b>paragraph</b>.' } });
    assert.equal(made.status, 200);
    assert.equal(made.body.slug, 'alpha-opens-a-penang-office');
    assert.equal((await pub(env, 'alpha/alpha-opens-a-penang-office')).status, 404, 'a draft is not public');
    assert.doesNotMatch((await pub(env, 'alpha')).html, /Penang/);

    assert.equal((await api(env, 'newsroom', 'PATCH', { cookie: owner.cookie, qs: '?id=' + made.body.id, body: { action: 'publish' } })).status, 200);
    const page = await pub(env, 'alpha/alpha-opens-a-penang-office');
    assert.equal(page.status, 200);
    assert.match(page.html, /<h1>Alpha opens a Penang office<\/h1>/);
    assert.match(page.html, /<p>Second &lt;b&gt;paragraph&lt;\/b&gt;\.<\/p>/, 'text is escaped, never run as HTML');
    assert.match(page.cache, /public, max-age=300/);
    assert.match((await pub(env, 'alpha')).html, /alpha-opens-a-penang-office/);

    assert.equal((await api(env, 'newsroom', 'PATCH', { cookie: owner.cookie, qs: '?id=' + made.body.id, body: { action: 'unpublish' } })).status, 200);
    assert.equal((await pub(env, 'alpha/alpha-opens-a-penang-office')).status, 404);
});

test('newsroom: publishing needs the address set up first, and another organisation cannot see or touch the releases', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Alpha' });
    const b = await signUp(env, { orgName: 'Beta' });
    const made = await api(env, 'newsroom', 'POST', { cookie: a.cookie, body: { title: 'Hello', body: 'Text' } });
    assert.equal((await api(env, 'newsroom', 'PATCH', { cookie: a.cookie, qs: '?id=' + made.body.id, body: { action: 'publish' } })).status, 409);
    assert.equal((await api(env, 'newsroom', 'GET', { cookie: b.cookie })).body.posts.length, 0);
    assert.equal((await api(env, 'newsroom', 'PATCH', { cookie: b.cookie, qs: '?id=' + made.body.id, body: { title: 'Hijack' } })).status, 404);
    assert.equal((await api(env, 'newsroom', 'DELETE', { cookie: b.cookie, qs: '?id=' + made.body.id })).status, 404);
});

test('newsroom helpers: slugs are clean and paragraphs are escaped', () => {
    assert.equal(slugify('Bank Négara: OPR kekal 3%!'), 'bank-negara-opr-kekal-3');
    assert.equal(slugify('!!!'), 'release');
    assert.equal(paragraphs('a\nb\n\n<script>x</script>'), '<p>a<br>b</p>\n<p>&lt;script&gt;x&lt;/script&gt;</p>');
});
