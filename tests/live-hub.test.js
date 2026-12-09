import test from 'node:test';
import assert from 'node:assert/strict';
import { notifyHub } from '../cron-worker/src/notify.js';
import { load } from './helpers.js';

test('a notification reaches the hub as a small message, never fails the caller, and does nothing for zero', async () => {
    const seen = [];
    const env = { LIVE_HUB: { idFromName: (n) => n, get: () => ({ fetch: async (u, init) => { seen.push([u, init.body]); return Response.json({ sent: 1 }); } }) } };
    assert.equal(await notifyHub(env, 'news', 3), true);
    assert.equal(JSON.parse(seen[0][1]).n, 3); assert.equal(JSON.parse(seen[0][1]).type, 'coverage');
    assert.equal(await notifyHub(env, 'news', 0), false, 'nothing new, nothing sent');
    assert.equal(await notifyHub({}, 'news', 1), false, 'no hub bound');
    assert.equal(await notifyHub({ LIVE_HUB: { idFromName: () => 'x', get: () => ({ fetch: async () => { throw new Error('down'); } }) } }, 'news', 1), false, 'a failed hub is swallowed');
});

test('/api/live: answers live:false without the binding, refuses another origin, and hands a same-site socket to the hub', async () => {
    const live = await load('functions/api/live.js');
    const url = 'https://app.example.com/api/live';
    assert.equal((await live.onRequestGet({ request: new Request(url), env: {} })).status, 404);
    let forwarded = 0;
    const env = { LIVE_HUB: { idFromName: () => 'main', get: () => ({ fetch: async () => { forwarded++; return new Response('hub'); } }) } };
    const ws = (origin) => new Request(url, { headers: { Upgrade: 'websocket', ...(origin ? { Origin: origin } : {}) } });
    assert.equal((await live.onRequestGet({ request: ws('https://evil.example'), env })).status, 403);
    assert.equal((await live.onRequestGet({ request: ws(null), env })).status, 403);
    assert.equal(forwarded, 0);
    assert.equal(await (await live.onRequestGet({ request: ws('https://app.example.com'), env })).text(), 'hub');
    assert.equal((await live.onRequestGet({ request: new Request(url), env })).status, 200, 'a plain request just says it is live');
});
