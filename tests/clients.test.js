import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, tokenFromLink } from './helpers.js';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('clients: create, list, edit, delete with validation', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Agency A' });
    const made = await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: '  Petronas  ', industry: 'Energy', logoUrl: PNG } });
    assert.equal(made.status, 200);
    const list = (await api(env, 'clients', 'GET', { cookie: u.cookie })).body;
    assert.equal(list.clients.length, 1);
    assert.equal(list.clients[0].name, 'Petronas', 'whitespace is trimmed');
    assert.equal(list.clients[0].logoUrl, PNG);

    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: 'petronas' } })).status, 409, 'names are unique, ignoring case');
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: '   ' } })).status, 400);

    const id = made.body.id;
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + id, body: { industry: 'Oil & Gas' } })).status, 200);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + id, body: { logoUrl: null } })).status, 200);
    const after = (await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients[0];
    assert.equal(after.industry, 'Oil & Gas');
    assert.equal(after.logoUrl, undefined, 'logo removed');
    assert.equal(after.name, 'Petronas', 'untouched fields are kept');

    const two = await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: 'Maybank' } });
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + two.body.id, body: { name: 'PETRONAS' } })).status, 409, 'rename cannot collide');

    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + id })).status, 200);
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: u.cookie, qs: '?id=' + id })).status, 404);
});

test('clients: only small inline images are accepted as logos', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    for (const bad of ['javascript:alert(1)', 'https://tracker.example.com/p.png', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/svg+xml;base64,PHN2Zz4=', PNG + '"onerror="x', 'data:image/png;base64,' + 'A'.repeat(150001)]) {
        const r = await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: 'Bad ' + bad.slice(0, 8), logoUrl: bad } });
        assert.equal(r.status, 400, `rejected: ${bad.slice(0, 30)}`);
    }
    assert.equal((await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients.length, 0);
});

test('clients: markup in names is stored as plain text for the page to escape', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: '<img src=x onerror=alert(1)>', industry: '"><script>' } });
    const c = (await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients[0];
    assert.equal(c.name, '<img src=x onerror=alert(1)>', 'stored as typed; escaping happens when rendering');
});

test('clients: organisations are isolated; members can add and edit, only owners delete', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const made = await api(env, 'clients', 'POST', { cookie: a.cookie, body: { name: 'Shared Client' } });

    assert.equal((await api(env, 'clients', 'GET', { cookie: b.cookie })).body.clients.length, 0);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: b.cookie, qs: '?id=' + made.body.id, body: { name: 'Hijacked' } })).status, 404);
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: b.cookie, qs: '?id=' + made.body.id })).status, 404);
    assert.equal((await api(env, 'clients', 'POST', { cookie: b.cookie, body: { name: 'Shared Client' } })).status, 200, 'same name is fine in another organisation');

    const inv = await api(env, 'team', 'POST', { cookie: a.cookie, body: { email: 'mia@example.com' } });
    const member = await api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(inv.body.link, 'invite'), name: 'Mia', password: 'member-password-1' } });
    assert.equal((await api(env, 'clients', 'GET', { cookie: member.cookie })).body.clients.length, 1, 'teammates see the same list');
    assert.equal((await api(env, 'clients', 'GET', { cookie: member.cookie })).body.canDelete, false);
    assert.equal((await api(env, 'clients', 'POST', { cookie: member.cookie, body: { name: 'From Mia' } })).status, 200);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: member.cookie, qs: '?id=' + made.body.id, body: { industry: 'Retail' } })).status, 200);
    assert.equal((await api(env, 'clients', 'DELETE', { cookie: member.cookie, qs: '?id=' + made.body.id })).status, 403);
    assert.equal((await api(env, 'clients', 'GET')).status, 401);
});

test('clients: importing browser-saved clients skips duplicates and bad entries, and respects the cap', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: 'Existing' } });
    const r = await api(env, 'clients', 'POST', { cookie: u.cookie, body: { import: [
        { name: 'Existing' }, { name: 'existing' }, { name: 'New One', industry: 'Retail', logoUrl: PNG },
        { name: '' }, { name: 'Bad Logo', logoUrl: 'https://x.example/a.png' }, { name: 'Another' },
    ] } });
    assert.equal(r.body.added, 2);
    assert.equal(r.body.skipped, 4);
    assert.equal((await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients.length, 3);

    const many = Array.from({ length: 101 }, (_, i) => ({ name: 'C' + i }));
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: { import: many } })).status, 400);
    const fill = Array.from({ length: 97 }, (_, i) => ({ name: 'Fill ' + i }));
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: { import: fill } })).body.added, 97);
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: 'One too many' } })).status, 400, 'organisation cap of 100');
});
