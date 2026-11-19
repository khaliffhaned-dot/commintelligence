import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';

const form = ({ type = 'image/jpeg', size = 2000, extra = '', review = true, reviewSize = 1000 } = {}) => {
    const fd = new FormData();
    fd.append('file', new File([new Uint8Array(size).fill(7), new TextEncoder().encode(extra)], 'x.jpg', { type }));
    if (review) fd.append('review', new File([new Uint8Array(reviewSize).fill(9)], 'review.jpg', { type: 'image/jpeg' }));
    return fd;
};

/** What a model replies in the forensic format: a verdict, a confidence and located findings. */
const forensic = (verdict, findings = [], confidence = 80) => ({ response: JSON.stringify({ verdict, confidence, findings, top_evidence: findings.map((f) => f.observation) }) });
const strong = (category, observation, region) => ({ category, observation, region, strength: 'strong' });
const TWO = [strong('hands', 'Hands look distorted', 'left hand'), strong('text', 'Warped background text', 'shop sign')];

test('image authenticity check: verdict bands, wording, provenance and failure handling', async () => {
    let reply, seen;
    const ai = { run: async (model, input) => { seen = { model, input }; if (reply instanceof Error) throw reply; return reply; } };
    const env = makeEnv({ ai });
    const u = await signUp(env);
    env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u.org.id); // this test is about verdicts, not plan limits
    const post = (opts) => api(env, 'detect', 'POST', { cookie: u.cookie, formData: form(opts) });

    reply = forensic('AI-generated', TWO, 90);
    let r = await post();
    assert.equal(r.body.verdict, 'likely_ai');
    assert.equal(r.body.review.aiLikelihood, 1);
    assert.equal(r.body.review.forensic.verdict, 'AI-generated');
    assert.equal(r.body.review.forensic.findings.length, 4, 'two findings from each of the two models');
    assert.equal(seen.input.messages[1].content[1].type, 'image_url', 'image goes inside the user message');

    reply = forensic('Likely authentic', [], 70);
    r = await post();
    assert.equal(r.body.verdict, 'unverified', 'no findings on a file with no camera data is not called authentic');
    r = await post({ extra: '<tiff:Make>Canon</tiff:Make>' });
    assert.equal(r.body.verdict, 'no_strong_signals');
    assert.match(r.body.limitations, /not proof/);

    reply = forensic('Likely authentic', [], 90);
    r = await post({ extra: '<x>trainedAlgorithmicMedia</x>' });
    assert.equal(r.body.verdict, 'declared_ai', 'declared AI metadata overrides a clean review');

    reply = { response: 'a lot' };
    r = await post();
    assert.equal(r.status, 200);
    assert.equal(r.body.verdict, 'not_checked');
    assert.equal(r.body.review.forensic, null);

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

test('image check: a strong verdict alone is not enough, and a generator is only read from metadata fields', async () => {
    let reply;
    const env = makeEnv({ ai: { run: async () => reply } });
    const u = await signUp(env);
    env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u.org.id); // this test is about verdicts, not plan limits
    const post = (opts) => api(env, 'detect', 'POST', { cookie: u.cookie, formData: form(opts) });
    reply = forensic('AI-generated', [strong('hands', 'one vague sign', 'left hand')], 97);
    assert.equal((await post()).body.verdict, 'inconclusive', 'one located sign is not enough to call it AI');
    reply = forensic('AI-generated', [{ category: 'hands', observation: 'feels fake', region: '', strength: 'strong' }, { category: 'faces', observation: 'odd skin', region: '', strength: 'strong' }], 97);
    assert.equal((await post()).body.verdict, 'inconclusive', 'findings that name no region do not count');
    reply = forensic('AI-generated', [], 97);
    assert.equal((await post()).body.verdict, 'inconclusive');
    // short generator names appearing in ordinary bytes must not be reported
    reply = forensic('Likely authentic', [], 80);
    const r = await post({ extra: 'xx Flux yy Imagen zz Gemini ww' });
    assert.equal(r.body.provenance.generator, null);
    assert.notEqual(r.body.verdict, 'declared_ai');
    // but one written into a metadata field is a real declaration
    const d = await post({ extra: '<xmp:CreatorTool>Midjourney</xmp:CreatorTool>' });
    assert.equal(d.body.provenance.generator, 'Midjourney');
    assert.equal(d.body.verdict, 'declared_ai');
});

test('image check: the response carries everything the screen shows (per-model verdicts, located findings, evidence, which models failed)', async () => {
    const QWEN = '@cf/qwen/qwen3.8-27b', DEEPSEEK = '@cf/deepseek-ai/deepseek-v4.1-flash-1017';
    const env = makeEnv({ ai: { run: async (m) => { if (m !== QWEN) throw new Error('429: busy'); return forensic('Likely AI-generated', [strong('Hands & fingers', 'six fingers', 'left hand'), { category: 'lighting', observation: 'shadow points the wrong way', region: 'under the chair', strength: 'weak' }], 72); } } });
    const u = await signUp(env);
    env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u.org.id);
    const r = await api(env, 'detect', 'POST', { cookie: u.cookie, formData: form() });
    const f = r.body.review.forensic;
    assert.deepEqual([f.verdict, f.confidence, f.models, f.failed], ['Likely AI-generated', 'low', ['r1'], [{ model: 'r2', error: 'unavailable' }]], 'one reviewer failed: confidence is forced to low, and nothing says which model');
    assert.deepEqual(f.perModel.r1, { verdict: 'Likely AI-generated', confidence: 72 });
    assert.deepEqual(f.findings.map((x) => [x.category, x.region, x.strength, x.model]), [['hands', 'left hand', 'strong', 'r1'], ['lighting', 'under the chair', 'weak', 'r1']], 'free-form categories are mapped to the seven areas');
    assert.match(f.evidence, /six fingers/);
    assert.deepEqual(r.body.review.modelsFailed, ['r2'], 'the older fields are still there, as aliases');
    assert.doesNotMatch(JSON.stringify(r.body), /qwen|deepseek|llama|glm|@cf\/|retired/i, 'no model id or provider leaves the server');
});
