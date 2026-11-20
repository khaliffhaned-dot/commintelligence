import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, bizSignUp } from './helpers.js';
import { ROUTES } from '../functions/api/v1/_registry.js';
import * as mw from '../functions/api/_middleware.js';

async function call(env, u, method) {
    const request = new Request('https://app.example.com/api/stream', { method, headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'CF-Connecting-IP': '10.8.8.' + Math.floor(Math.random() * 200) } });
    const data = {};
    const h = ROUTES['/api/stream']['onRequest' + method[0] + method.slice(1).toLowerCase()];
    const res = await mw.onRequest({ request, env, data, next: () => h({ request, env, data }) });
    return { status: res.status, body: await res.json().catch(() => null) };
}

test('stream: not set up means a clear 503 and no outside call; the app keeps its normal upload', async () => {
    const env = makeEnv({});
    const u = await bizSignUp(env, { orgName: 'Video Agency' });
    assert.equal((await call(env, u, 'GET')).body.enabled, false);
    const r = await call(env, u, 'POST');
    assert.equal(r.status, 503);
    assert.match(r.body.error, /50 MB still work/);
});

test('stream: with credentials it asks Cloudflare for a private, time-limited direct upload and hands back only the one-time address', async () => {
    const env = makeEnv({ extra: { STREAM_ACCOUNT_ID: 'acct1', STREAM_API_TOKEN: 'secret-token' } });
    const u = await bizSignUp(env, { orgName: 'Video Agency' });
    const real = globalThis.fetch, seen = [];
    globalThis.fetch = async (url, init) => { seen.push({ url: String(url), init }); return new Response(JSON.stringify({ success: true, result: { uploadURL: 'https://upload.videodelivery.net/abc', uid: 'uid123' } }), { status: 200 }); };
    try {
        assert.equal((await call(env, u, 'GET')).body.enabled, true);
        const r = await call(env, u, 'POST');
        assert.equal(r.status, 200);
        assert.deepEqual(r.body, { uploadURL: 'https://upload.videodelivery.net/abc', uid: 'uid123' });
        assert.equal(seen.length, 1);
        assert.match(seen[0].url, /\/accounts\/acct1\/stream\/direct_upload$/);
        const sent = JSON.parse(seen[0].init.body);
        assert.equal(sent.requireSignedURLs, true);
        assert.equal(sent.maxDurationSeconds, 1800);
        assert.doesNotMatch(JSON.stringify(r.body), /secret-token/);
        globalThis.fetch = async () => new Response('{"success":false}', { status: 500 });
        const bad = await call(env, u, 'POST');
        assert.equal(bad.status, 502);
        assert.doesNotMatch(JSON.stringify(bad.body), /secret-token|acct1/);
    } finally { globalThis.fetch = real; }
});

test('stream: playback and linking are scoped to the organisation, only link videos made for it, and the player address is a short-lived signed one', async () => {
    const env = makeEnv({ extra: { STREAM_ACCOUNT_ID: 'acct1', STREAM_API_TOKEN: 'secret-token' } });
    const u = await bizSignUp(env, { orgName: 'Video Agency' });
    const orgId = env.sql.prepare('SELECT id FROM orgs').get().id;
    const ins = env.sql.prepare("INSERT INTO audio_transcripts (id, org_id, source, kind, language, duration_sec, segments, created_at) VALUES (?,?,?,?,?,?,?,?)");
    ins.run('clip1', orgId, 'TV', 'video', 'auto', 60, '[]', 1); ins.run('clip2', 'other-org', 'TV', 'video', 'auto', 60, '[]', 1);
    const uid = 'a'.repeat(32), real = globalThis.fetch;
    const send = async (method, qs, body) => {
        const request = new Request('https://app.example.com/api/stream' + qs, { method, body: body ? JSON.stringify(body) : undefined, headers: { Cookie: u.cookie, 'X-Requested-With': 'fetch', 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.9.9.9' } });
        const data = {}; const h = ROUTES['/api/stream']['onRequest' + method[0] + method.slice(1).toLowerCase()];
        const res = await mw.onRequest({ request, env, data, next: () => h({ request, env, data }) });
        return { status: res.status, body: await res.json().catch(() => null) };
    };
    try {
        globalThis.fetch = async (url) => new Response(JSON.stringify({ success: true, result: { meta: { org: String(url).includes(uid) ? 'someone-else' : orgId } } }), { status: 200 });
        assert.equal((await send('PATCH', '', { clipId: 'clip1', uid })).status, 403, 'a video made for another organisation is refused');
        assert.equal((await send('PATCH', '', { clipId: 'clip2', uid })).status, 404, 'a clip of another organisation is not found');
        assert.equal((await send('PATCH', '', { clipId: 'clip1', uid: 'nope' })).status, 400);
        globalThis.fetch = async () => new Response(JSON.stringify({ success: true, result: { meta: { org: orgId } } }), { status: 200 });
        assert.equal((await send('PATCH', '', { clipId: 'clip1', uid })).status, 200);
        assert.equal(env.sql.prepare('SELECT stream_uid FROM audio_transcripts WHERE id = ?').get('clip1').stream_uid, uid);
        let tokenBody = null;
        globalThis.fetch = async (url, init) => { tokenBody = JSON.parse(init.body); return new Response(JSON.stringify({ success: true, result: { token: 'tok123' } }), { status: 200 }); };
        const g = await send('GET', '?clip=clip1');
        assert.equal(g.body.url, 'https://iframe.videodelivery.net/tok123');
        assert.ok(tokenBody.exp > Date.now() / 1000 && tokenBody.exp < Date.now() / 1000 + 3700);
        assert.equal((await send('GET', '?clip=clip2')).status, 404);
        assert.doesNotMatch(JSON.stringify(g.body), /secret-token/);
    } finally { globalThis.fetch = real; }
});
