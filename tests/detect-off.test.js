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

test('image check: the screen is reachable from the Verify menu under an Experimental warning; Claim Check still does not offer it, and the backend stays off until IMAGE_CHECK is "on"', () => {
    const tsx = read('../index.tsx');
    assert.match(tsx, /data-view="veritas-deepfake-view">Deepfake Detection<\/a>/, 'in the menu, so the screen is findable');
    assert.match(tsx, /Deepfake Detection <span class="badge badge-ghost">Experimental<\/span>/, 'labelled experimental on the screen');
    assert.match(tsx, /This tool cannot tell you that an image is real/, 'the honest warning stays first');
    assert.doesNotMatch(tsx, /<button[^>]*id="claim-to-image"/, 'Claim Check does not push the check');
    assert.match(tsx, /function renderVeritasDeepfakeView/, 'kept, not deleted');
    assert.doesNotMatch(read('../index.html'), /Claims and images/);
});
