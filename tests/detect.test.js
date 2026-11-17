import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

const form = ({ type = 'image/jpeg', size = 2000, extra = '', review = true, reviewSize = 1000 } = {}) => {
    const fd = new FormData();
    fd.append('file', new File([new Uint8Array(size).fill(7), new TextEncoder().encode(extra)], 'x.jpg', { type }));
    if (review) fd.append('review', new File([new Uint8Array(reviewSize).fill(9)], 'review.jpg', { type: 'image/jpeg' }));
    return fd;
};

test('image authenticity check: verdict bands, wording, provenance and failure handling', async () => {
    let reply, seen;
    const ai = { run: async (model, input) => { seen = { model, input }; if (reply instanceof Error) throw reply; return reply; } };
    const env = makeEnv({ ai });
    const u = await signUp(env);
    const post = (opts) => api(env, 'detect', 'POST', { cookie: u.cookie, formData: form(opts) });

    reply = { response: { aiLikelihood: 92, indicators: ['Hands look distorted'], reasoning: 'Artifacts.' } };
    let r = await post();
    assert.equal(r.body.verdict, 'likely_ai');
    assert.equal(r.body.review.aiLikelihood, 0.92);
    assert.equal(seen.input.messages[1].content[1].type, 'image_url', 'image goes inside the user message');

    reply = { aiLikelihood: 5, indicators: [], reasoning: 'natural' };
    r = await post();
    assert.equal(r.body.verdict, 'no_strong_signals');
    assert.match(r.body.limitations, /not proof/);

    reply = { aiLikelihood: 3 };
    r = await post({ extra: '<x>trainedAlgorithmicMedia</x>' });
    assert.equal(r.body.verdict, 'declared_ai', 'declared AI metadata overrides a clean score');

    reply = { aiLikelihood: 'a lot' };
    r = await post();
    assert.equal(r.status, 200);
    assert.equal(r.body.verdict, 'not_checked');

    reply = new Error('3030: boom');
    r = await post();
    assert.equal(r.body.verdict, 'not_checked');
    assert.ok(!JSON.stringify(r.body).includes('3030'), 'provider errors are not leaked');

    assert.equal((await post({ type: 'application/pdf' })).status, 415);
    assert.equal((await post({ size: 11 * 1024 * 1024 })).status, 413);
    assert.equal((await post({ reviewSize: 4 * 1024 * 1024 })).status, 413);
    assert.equal((await api(env, 'detect', 'POST', { formData: form() })).status, 401, 'sign-in required');
});
