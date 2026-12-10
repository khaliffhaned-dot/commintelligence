import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { mergeVisionJson, resetRetiredModels } from '../functions/_lib/vision-models.js';

const QWEN = '@cf/qwen/qwen3.8-27b', DEEPSEEK = '@cf/deepseek-ai/deepseek-v4.1-flash-1017';
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const JPEG = b64([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
const HEIC = b64([0, 0, 0, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 1, 2, 3, 4]);
const TEXT = b64(Array.from(new TextEncoder().encode('hello this is not an image at all')));
const reply = (o) => ({ response: JSON.stringify(o) });

beforeEach(() => resetRetiredModels());

function setup(answerFor) {
    const calls = [];
    const ai = { run: async (model, input) => { calls.push({ model, input }); const a = answerFor(model); if (a instanceof Error) throw a; return a; } };
    return { calls, ai };
}
async function ask(env, cookie, data, mime = 'image/jpeg') {
    return api(env, 'ai', 'POST', { cookie, body: { prompt: 'Return a single valid JSON object with description, identifiedObjects and brandSafety.', imageParts: [{ mimeType: mime, data }] } });
}

test('mergeVisionJson: objects are pooled without repeats, the most cautious brand-safety rating wins, the rest is the first model\'s', () => {
    const m = mergeVisionJson([
        { description: 'First description', identifiedObjects: ['Woman', 'Bed'], brandSafety: 'Safe' },
        { description: 'Second', identified_objects: ['bed', 'Lamp'], brand_safety: 'high-risk' },
    ]);
    assert.equal(m.description, 'First description');
    assert.deepEqual(m.identifiedObjects, ['Woman', 'Bed', 'Lamp']);
    assert.equal(m.brandSafety, 'High-Risk', 'one High-Risk is not averaged away');
    assert.deepEqual(mergeVisionJson([{ description: 'x' }, { description: 'y' }]), { description: 'x' }, 'nothing is invented when the keys are absent');
    assert.equal(mergeVisionJson([{ brandSafety: 'Neutral' }, { brandSafety: 'Safe' }]).brandSafety, 'Neutral');
    assert.deepEqual(mergeVisionJson([{ objects: 'a, b' }, { objects: [{ name: 'c' }] }]).objects, ['a', 'b', 'c']);
});

test('mergeVisionJson: risk checks keep the worst reading, lists are pooled, the lowest confidence wins', () => {
    const m = mergeVisionJson([
        { brandSafety: 'Safe', brandSafetyReasoning: 'calm', riskChecks: [{ check: 'Political content', severity: 'None', details: 'none' }], textInImage: ['OPEN'], recommendedActions: ['Use it'], confidence: 'High' },
        { brandSafety: 'High-Risk', brandSafetyReasoning: 'a banner', risk_checks: [{ check: 'political content', severity: 'High', details: 'party banner' }], textInImage: ['open', 'SALE'], recommendedActions: ['Crop it'], confidence: 'Medium' },
    ]);
    assert.equal(m.riskChecks.length, 1);
    assert.equal(m.riskChecks[0].severity, 'High');
    assert.equal(m.riskChecks[0].details, 'party banner');
    assert.deepEqual(m.textInImage, ['OPEN', 'SALE']);
    assert.deepEqual(m.recommendedActions, ['Use it', 'Crop it']);
    assert.equal(m.confidence, 'Medium');
    assert.equal(m.brandSafetyReasoning, 'a banner', 'the reasoning comes from the model with the most cautious rating');
});

test('image analysis screen: both models are asked, their answers are merged, and the response says which answered', async () => {
    const { calls, ai } = setup((m) => reply(m === QWEN
        ? { description: 'A cat on a sofa', identifiedObjects: ['Cat', 'Sofa'], brandSafety: 'Safe' }
        : { description: 'A pet indoors', identifiedObjects: ['cat', 'Plant'], brandSafety: 'Neutral' }));
    const env = makeEnv({ ai });
    const u = await signUp(env);
    env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u.org.id);
    const r = await ask(env, u.cookie, JPEG);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(calls.map((c) => c.model).sort(), [DEEPSEEK, QWEN].sort());
    assert.ok(calls.every((c) => c.input.messages.at(-1).content[1].image_url.url.startsWith('data:image/jpeg;base64,')), 'the models get the picture inside the message');
    assert.deepEqual(r.body.result.identifiedObjects, ['Cat', 'Sofa', 'Plant']);
    assert.equal(r.body.result.brandSafety, 'Neutral');
    assert.equal(r.body.result.description, 'A cat on a sofa');
    assert.equal(r.body.models, undefined, 'which models answered stays on the server');
    assert.doesNotMatch(JSON.stringify(r.body), /qwen|deepseek|llama|glm|@cf\//i);
});

test('image analysis screen: one model failing or replying in prose still gives an answer from the other, and says so; both failing is a clear error', async () => {
    const half = setup((m) => (m === DEEPSEEK ? new Error('3040: busy') : reply({ description: 'ok', identifiedObjects: ['x'], brandSafety: 'Safe' })));
    const env = makeEnv({ ai: half.ai });
    const u = await signUp(env);
    let r = await ask(env, u.cookie, JPEG);
    assert.equal(r.status, 200);
    assert.equal(r.body.result.description, 'ok');
    assert.ok(!JSON.stringify(r.body).includes('3040'), 'provider error text is not passed on');

    const prose = setup((m) => (m === DEEPSEEK ? { response: 'I cannot help with that.' } : reply({ description: 'ok', identifiedObjects: [], brandSafety: 'High-Risk' })));
    const env2 = makeEnv({ ai: prose.ai });
    const u2 = await signUp(env2);
    r = await ask(env2, u2.cookie, JPEG);
    assert.deepEqual([r.status, r.body.result.brandSafety], [200, 'High-Risk']);

    const dead = setup(() => new Error('down'));
    const env3 = makeEnv({ ai: dead.ai });
    const u3 = await signUp(env3);
    r = await ask(env3, u3.cookie, JPEG);
    assert.equal(r.status, 502);
    assert.match(r.body.error, /could not be analysed/);
});

test('image analysis screen: the format is judged by the bytes: HEIC and non-images get a clear refusal, not a silent failure', async () => {
    const { calls, ai } = setup(() => reply({ description: 'x' }));
    const env = makeEnv({ ai });
    const u = await signUp(env);
    let r = await ask(env, u.cookie, HEIC, 'image/jpeg'); // labelled JPEG, really HEIC
    assert.equal(r.status, 415);
    assert.match(r.body.error, /cannot read HEIC images.*JPEG or PNG/);
    r = await ask(env, u.cookie, TEXT, 'image/png');
    assert.equal(r.status, 415);
    r = await ask(env, u.cookie, '@@@@', 'image/png');
    assert.equal(r.status, 400);
    assert.equal(calls.length, 0, 'no model is asked about a file it cannot read');
    r = await ask(env, u.cookie, JPEG, 'application/octet-stream'); // a wrong label does not matter when the bytes are a JPEG
    assert.equal(r.status, 200);
});

test('text requests go to the drafting model first (SEA-LION v4), and AI_TEXT_MODEL can pin one', async () => {
    const { calls, ai } = setup(() => reply({ ok: true }));
    const env = makeEnv({ ai });
    const u = await signUp(env);
    const r = await api(env, 'ai', 'POST', { cookie: u.cookie, body: { prompt: 'Return JSON {"ok":true}' } });
    assert.equal(r.status, 200);
    assert.deepEqual(calls.map((c) => c.model), ['@cf/aisingapore/gemma-sea-lion-v4-27b-it']);
    calls.length = 0;
    const pinned = makeEnv({ ai, extra: { AI_TEXT_MODEL: '@cf/meta/llama-3.3-70b-instruct-fp8-fast' } });
    const p = await signUp(pinned);
    assert.equal((await api(pinned, 'ai', 'POST', { cookie: p.cookie, body: { prompt: 'Return JSON {"ok":true}' } })).status, 200);
    assert.deepEqual(calls.map((c) => c.model), ['@cf/meta/llama-3.3-70b-instruct-fp8-fast']);
});
