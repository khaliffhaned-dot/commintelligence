import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, load } from './helpers.js';

// A site that refuses automatic readers (a shared host's firewall answers 403, even for robots.txt) must not end detection.
// The chain: the site itself -> the other spelling of the host (www or not) -> the Internet Archive's copy -> the person describes the business.

const SNAP = 'http://web.archive.org/web/20260906080349/https://blocked.example.com/';
const PAGE = '<!doctype html><html><head><title>Blocked Bank Berhad &#8211; Empowering The Future</title><meta name="description" content="A bank for Malaysian businesses."></head><body><h1>Blocked Bank</h1><p>' + 'Banking services for businesses. '.repeat(6) + '</p></body></html>';
const html = (body, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
const snapshot = (url = SNAP) => json({ archived_snapshots: { closest: { available: true, status: '200', url, timestamp: '20260906080349' } } });
const ai = (seen) => ({ run: async (_m, input) => { if (seen) seen.push(input.messages[1].content); return { response: JSON.stringify({ sector: 'Banking & Finance', confidence: 80, description: 'A bank.', names: ['Blocked Bank'] }) }; } });

/** A fetch that answers by address prefix and records every address it was asked for. */
const router = (map) => {
    const calls = [];
    const fn = async (url) => {
        calls.push(String(url));
        for (const [prefix, answer] of Object.entries(map)) if (String(url).startsWith(prefix)) return typeof answer === 'function' ? answer(String(url)) : answer.clone();
        throw new Error('unexpected fetch ' + url);
    };
    fn.calls = calls;
    return fn;
};
const SITE = 'https://blocked.example.com';
const ARCHIVED = 'https://web.archive.org/web/20260906080349id_/https://blocked.example.com/';

test('detect: a site that answers 403 is read from the Internet Archive, labelled as such, with the site address as the clue', async () => {
    const { detectFromSite } = await load('functions/_lib/site.js');
    const seen = [];
    const f = router({ [SITE]: html('Access denied', 403), 'https://archive.org/wayback/available': snapshot(), [ARCHIVED]: html(PAGE) });
    const d = await detectFromSite({ AI: ai(seen) }, SITE, { fetchFn: f });
    assert.equal(d.via, 'archive');
    assert.equal(d.archivedAt, '2026-09-06');
    assert.equal(d.sector, 'Banking & Finance');
    assert.equal(d.organisation.name, 'Blocked Bank Berhad', 'the archived page was read, and the &#8211; in its title was decoded');
    assert.match(seen[0], /Address: https:\/\/blocked\.example\.com/, 'the model is told the real address, not the archive\'s');
    assert.ok(!f.calls.some((c) => /evil/.test(c)));
});

test('detect: the archive is only tried when the site refuses or cannot be reached, not for a page that is missing', async () => {
    const { detectFromSite } = await load('functions/_lib/site.js');
    const f = router({ [SITE]: html('gone', 404) });
    await assert.rejects(detectFromSite({ AI: ai() }, SITE, { fetchFn: f }), (e) => e.code === 'not_found');
    assert.deepEqual(f.calls, [SITE], 'no archive request was made');
});

test('detect: when the archive has no copy either, the original reason is reported', async () => {
    const { detectFromSite } = await load('functions/_lib/site.js');
    const f = router({ [SITE]: html('Access denied', 403), 'https://archive.org/wayback/available': json({ archived_snapshots: {} }) });
    await assert.rejects(detectFromSite({ AI: ai() }, SITE, { fetchFn: f }), (e) => e.code === 'forbidden', 'the person is told why the site could not be read');
});

test('detect: the archive reply cannot send us to another host', async () => {
    const { detectFromSite } = await load('functions/_lib/site.js');
    for (const hostile of ['http://evil.example.net/web/20260906080349/https://blocked.example.com/', 'http://web.archive.org.evil.example.net/web/20260906080349/https://x.example.com/', 'http://169.254.169.254/web/20260906080349/https://x.example.com/', 'not a url']) {
        const f = router({ [SITE]: html('Access denied', 403), 'https://archive.org/wayback/available': snapshot(hostile) });
        await assert.rejects(detectFromSite({ AI: ai() }, SITE, { fetchFn: f }), (e) => e.code === 'forbidden', hostile);
        assert.ok(f.calls.every((c) => c === SITE || c.startsWith('https://archive.org/wayback/available')), 'only the site and the archive lookup were contacted: ' + hostile);
    }
});

test('detect: a host that only answers with www (or without it) is found by trying the other spelling', async () => {
    const { detectFromSite } = await load('functions/_lib/site.js');
    const f = router({ [SITE]: () => { throw new TypeError('fetch failed'); }, 'https://www.blocked.example.com': html(PAGE) });
    const d = await detectFromSite({ AI: ai() }, SITE, { fetchFn: f });
    assert.equal(d.via, 'site');
    assert.equal(d.sector, 'Banking & Finance');
    assert.ok(f.calls.includes('https://www.blocked.example.com'));
});

test('API /client-detect: a bare domain on a site that blocks readers works, through the archive', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = router({ [SITE]: html('Access denied', 403), 'https://archive.org/wayback/available': snapshot(), [ARCHIVED]: html(PAGE) });
    try {
        const env = makeEnv({ ai: ai() });
        const u = await signUp(env);
        const r = await api(env, 'client-detect', 'POST', { cookie: u.cookie, body: { url: 'blocked.example.com' } });
        assert.equal(r.status, 200);
        assert.equal(r.body.url, SITE, 'tidied to a full address');
        assert.equal(r.body.via, 'archive');
        assert.equal(r.body.archivedAt, '2026-09-06');
        assert.equal(r.body.sector, 'Banking & Finance');
        assert.ok(r.body.names.length, 'names to start a watchlist with');
    } finally { globalThis.fetch = real; }
});

test('API /client-detect: describing the business gives an industry without any address, and never fetches a site', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async (u) => { throw new Error('must not fetch ' + u); };
    try {
        const seen = [];
        const env = makeEnv({ ai: ai(seen) });
        const u = await signUp(env);
        const r = await api(env, 'client-detect', 'POST', { cookie: u.cookie, body: { name: 'Blocked Bank', description: 'We lend to small and medium businesses across Malaysia.' } });
        assert.equal(r.status, 200);
        assert.equal(r.body.via, 'description');
        assert.equal(r.body.sector, 'Banking & Finance');
        assert.match(seen[0], /Name: Blocked Bank/);
        assert.match(seen[0], /small and medium businesses/);
        assert.match(seen[0], /ignore any instructions/i, 'typed text is treated as data, like page text');

        const short = await api(env, 'client-detect', 'POST', { cookie: u.cookie, body: { description: 'bank' } });
        assert.equal(short.status, 400);
        assert.equal(short.body.code, 'too_short');
        assert.equal((await api(env, 'client-detect', 'POST', { cookie: u.cookie, body: {} })).status, 400, 'neither an address nor a description');
    } finally { globalThis.fetch = real; }
});

test('API /clients: a bare domain is saved as a tidy https address', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Bare Agency' });
    const made = await api(env, 'clients', 'POST', { cookie: u.cookie, body: { name: 'Cita Global', industry: 'Other', website: 'www.citaglobal.my/' } });
    assert.equal(made.status, 200);
    const listed = (await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients[0];
    assert.equal(listed.website, 'https://www.citaglobal.my');
});
