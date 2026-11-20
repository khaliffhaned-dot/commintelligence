import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, bizSignUp, api, site } from './helpers.js';
import { containsAny } from '../functions/_lib/sqltext.js';
import { withClientName } from '../functions/_lib/watchlist.js';

const NAME = 'Public Relations Practitioners Society of Malaysia (PRactitioners)';

test('a name over the term length limit, with a bracketed short form, still gives the client terms to find', () => {
    const wl = withClientName(null, NAME);
    assert.deepEqual(wl.include, ['Public Relations Practitioners Society of Malaysia', 'Public Relations Practitioners Society', 'PRactitioners']);
    assert.deepEqual(withClientName(null, 'Maybank').include, ['Maybank'], 'ordinary names are unchanged');
});

test('looking for nothing matches nothing, instead of building an empty () that the database rejects', () => {
    assert.deepEqual(containsAny('title', []), { clause: '0', args: [] });
    assert.match(containsAny('title', ['a']).clause, /^\(INSTR/);
});

test('Client Coverage loads for a client with a long name and no saved watchlist (it used to fail with a server error)', async () => {
    const env = makeEnv({});
    const u = await bizSignUp(env, { orgName: 'Esekelet' });
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Temp', { industry: 'Banking & Finance' }) });
    env.sql.prepare("UPDATE clients SET watchlist = NULL, name = ?, industry = 'Public Relations'").run(NAME);
    for (const qs of ['days=7', 'days=30', 'days=90']) {
        const r = await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: `?clientId=${c.body.id}&${qs}` });
        assert.equal(r.status, 200, qs + ' ' + JSON.stringify(r.body));
    }
    const all = await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: '?portfolio=1&days=30' });
    assert.equal(all.status, 200, 'and so does the All Clients overview');
});
