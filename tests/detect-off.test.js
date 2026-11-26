import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { api, makeEnv, signUp } from './helpers.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('image check: switched off unless IMAGE_CHECK is "on"; no AI model is called and nothing is counted', async () => {
    let calls = 0;
    const env = makeEnv({ ai: { run: async () => { calls++; return { response: '{}' }; } }, extra: { IMAGE_CHECK: undefined } });
    const owner = await signUp(env, { orgName: 'Alpha' });
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' }), 'x.jpg');
    const r = await api(env, 'detect', 'POST', { cookie: owner.cookie, formData: fd });
    assert.equal(r.status, 410);
    assert.equal(r.body.code, 'feature_disabled');
    assert.match(r.body.error, /switched off because it gave unreliable results/);
    assert.equal(calls, 0, 'no model was asked');
});

test('image check: the app no longer offers it (menu item and Claim Check button removed; the code stays)', () => {
    const tsx = read('../index.tsx');
    assert.doesNotMatch(tsx, /data-view="veritas-deepfake-view">Deepfake Detection</);
    assert.doesNotMatch(tsx, /<button[^>]*id="claim-to-image"/);
    assert.match(tsx, /function renderVeritasDeepfakeView/, 'kept, not deleted');
    assert.doesNotMatch(read('../index.html'), /Claims and images/);
});
