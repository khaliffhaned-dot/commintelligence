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
    env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u.org.id); // this test is about verdicts, not plan limits
    const post = (opts) => api(env, 'detect', 'POST', { cookie: u.cookie, formData: form(opts) });

    reply = { response: { aiLikelihood: 92, indicators: ['Hands look distorted', 'Warped background text'], reasoning: 'Artifacts.' } };
    let r = await post();
    assert.equal(r.body.verdict, 'likely_ai');
    assert.equal(r.body.review.aiLikelihood, 0.92);
    assert.equal(seen.input.messages[1].content[1].type, 'image_url', 'image goes inside the user message');

    reply = { aiLikelihood: 5, indicators: [], reasoning: 'natural' };
    r = await post();
    assert.equal(r.body.verdict, 'unverified', 'a low score on a file with no camera data is not called authentic');
    r = await post({ extra: '<tiff:Make>Canon</tiff:Make>' });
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
    assert.equal((await post({ size: 26 * 1024 * 1024 })).status, 413, 'the limit is 25 MB');
    assert.equal((await post({ size: 12 * 1024 * 1024 })).status, 200, 'a 12 MB image is fine now');
    const big = await post({ reviewSize: 4 * 1024 * 1024 });
    assert.equal(big.status, 200, 'an oversize review copy is not an error: the check goes on with what it can use');
    assert.equal((await api(env, 'detect', 'POST', { formData: form() })).status, 401, 'sign-in required');
});

test('image check: a high score alone is not enough, and a generator is only read from metadata fields', async () => {
    let reply;
    const env = makeEnv({ ai: { run: async () => reply } });
    const u = await signUp(env);
    env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u.org.id); // this test is about verdicts, not plan limits
    const post = (opts) => api(env, 'detect', 'POST', { cookie: u.cookie, formData: form(opts) });
    reply = { aiLikelihood: 97, indicators: ['one vague sign'] };
    assert.equal((await post()).body.verdict, 'inconclusive', 'one sign is not enough to call it AI');
    reply = { aiLikelihood: 97, indicators: [] };
    assert.equal((await post()).body.verdict, 'inconclusive');
    // short generator names appearing in ordinary bytes must not be reported
    reply = { aiLikelihood: 10, indicators: [] };
    const r = await post({ extra: 'xx Flux yy Imagen zz Gemini ww' });
    assert.equal(r.body.provenance.generator, null);
    assert.notEqual(r.body.verdict, 'declared_ai');
    // but one written into a metadata field is a real declaration
    const d = await post({ extra: '<xmp:CreatorTool>Midjourney</xmp:CreatorTool>' });
    assert.equal(d.body.provenance.generator, 'Midjourney');
    assert.equal(d.body.verdict, 'declared_ai');
});
