import test from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet } from '../functions/api/public/outlet-icon.js';

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const B64 = 'data:image/png;base64,' + Buffer.from(PNG).toString('base64');

/** A workspace whose stored coverage comes from `hosts`, with a KV that starts holding `kv`. */
const envFor = (hosts, kv = {}) => ({
    DB: { prepare: (sql) => ({ bind: (...b) => ({ first: async () => (sql.includes('FROM items') && hosts.some((h) => b[0].includes(`//${h}/`)) ? { ok: 1 } : null) }) }) },
    CACHE: { store: kv, get: async (k) => (k in kv ? kv[k] : null), put: async (k, v) => { kv[k] = v; } },
});
const get = (host, env) => onRequestGet({ request: new Request(`https://app.test/api/outlet-icon?host=${encodeURIComponent(host)}`), env });

test('a cached mark is served as the image itself, privately cached and not sniffable', async () => {
    const res = await get('www.nst.com.my', envFor(['www.nst.com.my'], { 'outleticon:www.nst.com.my': B64 }));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Type'), 'image/png');
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.match(res.headers.get('Cache-Control'), /private/);
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), PNG);
});

test('an outlet we store no coverage from is refused, so this is not a way to make the worker fetch any address', async () => {
    const res = await get('attacker.example.com', envFor(['www.nst.com.my']));
    assert.equal(res.status, 404);
    assert.match((await res.json()).error, /outlet we store coverage from/);
});

test('an internal or numeric address is refused before anything is looked up', async () => {
    for (const host of ['localhost', '127.0.0.1', '192.168.0.1', 'box.local', '[::1]']) {
        const res = await get(host, envFor([host]));
        assert.equal(res.status, 400, host);
    }
});

test('an outlet with no usable mark is remembered as a miss, so it is not fetched again all day', async () => {
    const kv = {};
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('<html><head></head></html>', { headers: { 'Content-Type': 'text/html' } });
    try {
    const res = await get('www.nomark.com.my', envFor(['www.nomark.com.my'], kv));
    assert.equal(res.status, 404);
    assert.equal(kv['outleticon:www.nomark.com.my'], 'none', 'the miss is stored');
    const again = await get('www.nomark.com.my', envFor([], kv));
    assert.equal(again.status, 404, 'and answered from the store, without asking the database again');
    } finally { globalThis.fetch = realFetch; }
});
