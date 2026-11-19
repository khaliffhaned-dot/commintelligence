import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { loadImage, ImageError, askBoth, visionModels, VISION_MODEL_A, VISION_MODEL_B } from '../functions/_lib/vision-models.js';
import { sniffImageMime } from '../functions/_lib/imagetype.js';
import { detectAIGenerated, detectObjects, captionImage, analyzeMedia } from '../functions/lib/vision.js';

const SECRET = 'cron-secret-0123456789abcdef-long';
const bytesOf = (...n) => new Uint8Array(n);
const PNG = bytesOf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0);
const dataUri = (bytes, mime = 'image/png') => `data:${mime};base64,${btoa(String.fromCharCode(...bytes))}`;
const ascii = (s) => new TextEncoder().encode(s);

/** A stand-in for env.AI that records every model it is asked for and answers per model. */
function fakeAI(answerFor) {
    const calls = [];
    return { calls, run: async (model, input) => { calls.push({ model, input }); const a = answerFor(model, input); if (a instanceof Error) throw a; return a; } };
}

// ---- the two models ----

test('the two models are Qwen 3.8 27B and GLM-5.3 Flash, and either slot can be repointed without a code change', () => {
    assert.deepEqual(visionModels({}), ['@cf/qwen/qwen3.8-27b', '@cf/zai-org/glm-5.3-flash']);
    assert.equal(VISION_MODEL_A, '@cf/qwen/qwen3.8-27b');
    assert.equal(VISION_MODEL_B, '@cf/zai-org/glm-5.3-flash');
    assert.deepEqual(visionModels({ AI_VISION_MODEL_B: '@cf/zai-org/glm-5.3' }), ['@cf/qwen/qwen3.8-27b', '@cf/zai-org/glm-5.3']);
});

test('askBoth: both models get the same image in the same request, and both answers come back', async () => {
    const ai = fakeAI((m) => ({ response: `answer from ${m}` }));
    const r = await askBoth({ AI: ai }, { prompt: 'what is this?', image: dataUri(PNG), task: 'vision.query' });
    assert.deepEqual(ai.calls.map((c) => c.model).sort(), ['@cf/qwen/qwen3.8-27b', '@cf/zai-org/glm-5.3-flash']);
    for (const c of ai.calls) assert.equal(c.input.messages.at(-1).content[1].image_url.url.startsWith('data:image/png;base64,'), true);
    assert.deepEqual(r.answers.map((a) => a.text).sort(), ['answer from @cf/qwen/qwen3.8-27b', 'answer from @cf/zai-org/glm-5.3-flash']);
    assert.deepEqual(r.failed, []);
});

test('askBoth: if one model fails (for example GLM once it is retired) the other still answers and the failure is reported; both failing is an error', async () => {
    const one = fakeAI((m) => (m.includes('glm') ? new Error('model retired: 5007') : { response: 'fine' }));
    const r = await askBoth({ AI: one }, { prompt: 'x', image: dataUri(PNG) });
    assert.deepEqual([r.answers.length, r.failed.map((f) => f.model)], [1, ['@cf/zai-org/glm-5.3-flash']]);
    assert.ok(!JSON.stringify(r).includes('5007'), 'provider error text is not passed on');
    await assert.rejects(askBoth({ AI: fakeAI(() => new Error('down')) }, { prompt: 'x', image: dataUri(PNG) }), /Neither vision model/);
});

test('askBoth: reads OpenAI-style replies, replies with JSON in text, and replies that are already objects', async () => {
    const shapes = {
        '@cf/qwen/qwen3.8-27b': { choices: [{ message: { content: 'Here: ```json\n{"verdict":"Authentic"}\n```' } }] },
        '@cf/zai-org/glm-5.3-flash': { response: { verdict: 'Authentic' } },
    };
    const r = await askBoth({ AI: fakeAI((m) => shapes[m]) }, { prompt: 'x', image: dataUri(PNG), expectJson: true });
    assert.deepEqual(r.answers.map((a) => a.json.verdict), ['Authentic', 'Authentic']);
});

// ---- analysis functions ----

test('detectAIGenerated: two models agreeing give one verdict; disagreeing gives Inconclusive; one model alone is low confidence', async () => {
    const mk = (v, c = 'high') => ({ response: JSON.stringify({ verdict: v, confidence: c, evidence: 'because' }) });
    let r = await detectAIGenerated({ AI: fakeAI(() => mk('AI-generated')) }, dataUri(PNG));
    assert.deepEqual([r.verdict, r.confidence, r.disagreement, r.models.length], ['AI-generated', 'high', false, 2]);
    r = await detectAIGenerated({ AI: fakeAI((m) => mk(m.includes('qwen') ? 'AI-generated' : 'Authentic')) }, dataUri(PNG));
    assert.deepEqual([r.verdict, r.confidence, r.disagreement], ['Inconclusive', 'low', true]);
    assert.equal(Object.keys(r.verdicts).length, 2, 'each model\'s own verdict is kept');
    r = await detectAIGenerated({ AI: fakeAI((m) => (m.includes('glm') ? new Error('x') : mk('Likely AI-generated', 'medium'))) }, dataUri(PNG));
    assert.deepEqual([r.verdict, r.models.length, r.failedModels.length], ['Likely AI-generated', 1, 1]);
});

test('detectObjects: boxes come back as fractions of the image whether the model used 0-1 or a 0-1000 grid', async () => {
    const out = {
        '@cf/qwen/qwen3.8-27b': { response: { objects: [{ label: 'logo', bbox: [100, 200, 500, 600] }] } },
        '@cf/zai-org/glm-5.3-flash': { response: { objects: [{ label: 'logo', bbox: [0.1, 0.2, 0.5, 0.6] }] } },
    };
    const r = await detectObjects({ AI: fakeAI((m) => out[m]) }, dataUri(PNG), 'logo');
    assert.deepEqual(r.objects[0], { label: 'logo', x_min: 0.1, y_min: 0.2, x_max: 0.5, y_max: 0.6 });
    assert.deepEqual(r.objectsByModel['@cf/zai-org/glm-5.3-flash'][0], r.objects[0]);
});

test('analyzeMedia: every part uses both models, and the result lists which answered', async () => {
    const ai = fakeAI(() => ({ response: JSON.stringify({ objects: [], verdict: 'Authentic', confidence: 'low', evidence: 'ok' }) }));
    const r = await analyzeMedia({ AI: ai }, dataUri(PNG), { includeAICheck: true, customQuestion: 'Is there a person?' });
    assert.deepEqual(r.modelsUsed.sort(), ['@cf/qwen/qwen3.8-27b', '@cf/zai-org/glm-5.3-flash']);
    assert.ok(r.caption && r.aiCheck && r.customAnswer !== undefined);
    assert.equal(new Set(ai.calls.map((c) => c.model)).size, 2, 'only these two models are used');
    const c = await captionImage({ AI: fakeAI(() => ({ response: 'a photo' })) }, dataUri(PNG), 'short');
    assert.equal(c.caption, 'a photo');
});

// ---- any image ----

test('image types are recognised from the bytes, whatever the file is called', () => {
    const cases = {
        'image/jpeg': bytesOf(0xff, 0xd8, 0xff, 0xe0, 0), 'image/png': PNG, 'image/gif': ascii('GIF89a....'), 'image/bmp': ascii('BM......'),
        'image/webp': ascii('RIFF....WEBPVP8 '), 'image/tiff': bytesOf(0x49, 0x49, 0x2a, 0), 'image/avif': ascii('\0\0\0\x1cftypavif'), 'image/heic': ascii('\0\0\0\x1cftypheic'),
        'image/svg+xml': ascii('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/x-icon': bytesOf(0, 0, 1, 0, 1),
    };
    for (const [mime, b] of Object.entries(cases)) assert.equal(sniffImageMime(b), mime);
    for (const b of [ascii('%PDF-1.7'), ascii('hello world'), bytesOf(1, 2, 3), new Uint8Array(0), ascii('<html><body>')]) assert.equal(sniffImageMime(b), null);
});

test('loadImage: a data URI of any image type works, whatever type it claims; non-images and bad data are refused', async () => {
    const bmp = await loadImage(dataUri(ascii('BM....\0\0\0\0'), 'application/octet-stream'));
    assert.equal(bmp.mime, 'image/bmp');
    assert.ok(bmp.dataUri.startsWith('data:image/bmp;base64,'), 'the type is the real one');
    for (const bad of ['', 'data:image/png;base64,@@@@', dataUri(ascii('%PDF-1.4....'), 'image/png'), 'data:image/png,notbase64', 'ftp://x.example.com/a.png', 'not a url']) {
        await assert.rejects(loadImage(bad), ImageError, bad.slice(0, 30));
    }
    await assert.rejects(loadImage(dataUri(PNG), { maxBytes: 3 }), (e) => e.status === 413);
});

test('loadImage: a web address is downloaded safely: public hosts only, redirects checked, size capped, content judged by its bytes', async () => {
    const img = (bytes, extra = {}) => ({ ok: true, status: 200, headers: new Headers(extra), body: new Response(bytes).body });
    const seen = [];
    const f = (map) => async (url, init) => { seen.push({ url, redirect: init.redirect }); const r = map[url]; if (!r) throw new Error('no route'); return r; };

    const ok = await loadImage('https://images.example-news.com/a', { fetchFn: f({ 'https://images.example-news.com/a': img(PNG) }) });
    assert.equal(ok.mime, 'image/png');
    assert.equal(seen[0].redirect, 'manual', 'redirects are followed by hand, each one checked');

    for (const blocked of ['http://localhost/a.png', 'https://127.0.0.1/a.png', 'https://10.1.2.3/a.png', 'https://intranet/a.png', 'https://user:pw@images.example-news.com/a.png', 'https://images.example-news.com:8443/a.png', 'file:///etc/passwd']) {
        await assert.rejects(loadImage(blocked, { fetchFn: f({}) }), /not allowed|web address/, blocked);
    }
    // a public address that redirects to an internal one is refused at the second step
    const redirect = { ok: false, status: 302, headers: new Headers({ location: 'http://169.254.169.254/latest/meta-data' }), body: null };
    await assert.rejects(loadImage('https://images.example-news.com/r', { fetchFn: f({ 'https://images.example-news.com/r': redirect }) }), /not allowed/);
    // too many redirects
    const loop = { ok: false, status: 301, headers: new Headers({ location: 'https://images.example-news.com/r' }), body: null };
    await assert.rejects(loadImage('https://images.example-news.com/r', { fetchFn: f({ 'https://images.example-news.com/r': loop }) }), /redirects too many/);
    // a page that says it is an image but is not
    await assert.rejects(loadImage('https://images.example-news.com/h', { fetchFn: f({ 'https://images.example-news.com/h': img(ascii('<html>hi</html>'), { 'content-type': 'image/png' }) }) }), (e) => e.status === 415);
    // size limits, declared and actual
    await assert.rejects(loadImage('https://images.example-news.com/b', { maxBytes: 5, fetchFn: f({ 'https://images.example-news.com/b': img(PNG, { 'content-length': '999' }) }) }), (e) => e.status === 413);
    await assert.rejects(loadImage('https://images.example-news.com/c', { maxBytes: 5, fetchFn: f({ 'https://images.example-news.com/c': img(PNG) }) }), (e) => e.status === 413);
    // the site is down
    await assert.rejects(loadImage('https://images.example-news.com/d', { fetchFn: f({ 'https://images.example-news.com/d': { ok: false, status: 404, headers: new Headers(), body: null } }) }), (e) => e.status === 502);
});

// ---- the two modules end to end ----

test('/api/vision/analyze: any image type in, both models used, models reported', async () => {
    const ai = fakeAI(() => ({ response: 'a bitmap picture' }));
    const env = makeEnv({ ai, extra: { CRON_SECRET: SECRET } });
    const r = await api(env, 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}`, 'X-Requested-With': '' }, body: { image: dataUri(ascii('BM....\0\0\0\0'), 'image/bmp'), mode: 'caption' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.models.sort(), ['@cf/qwen/qwen3.8-27b', '@cf/zai-org/glm-5.3-flash']);
    assert.equal(r.body.result.caption, 'a bitmap picture');
    assert.ok(ai.calls.every((c) => c.input.messages.at(-1).content[1].image_url.url.startsWith('data:image/bmp;base64,')), 'the models received the picture, with its real type');
    const stored = env.sql.prepare('SELECT image_source, model FROM vision_analyses').get();
    assert.equal(stored.image_source, 'data-uri', 'the image itself is never stored');
    assert.match(stored.model, /qwen3\.8-27b.*glm-5\.3-flash|glm-5\.3-flash.*qwen3\.8-27b/);

    const notImage = await api(env, 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}` }, body: { image: dataUri(ascii('%PDF-1.4 ....'), 'image/png') } });
    assert.equal(notImage.status, 415);
    const internal = await api(env, 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}` }, body: { image: 'http://169.254.169.254/x' } });
    assert.equal(internal.status, 400);
    const down = makeEnv({ ai: fakeAI(() => new Error('down')), extra: { CRON_SECRET: SECRET } });
    const failed = await api(down, 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}` }, body: { image: dataUri(PNG), mode: 'caption' } });
    assert.equal(failed.status, 500);
});

test('/api/detect: any image type is checked (by its bytes, not its label), and both models review it', async () => {
    const ai = fakeAI(() => ({ response: { aiLikelihood: 20, indicators: ['smooth skin'], reasoning: 'natural' } }));
    const env = makeEnv({ ai });
    const u = await signUp(env);
    env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u.org.id);
    const send = (bytes, name, type, review) => {
        const fd = new FormData();
        fd.append('file', new File([bytes], name, { type }));
        if (review) fd.append('review', new File([review], 'review.jpg', { type: 'image/jpeg' }));
        return api(env, 'detect', 'POST', { cookie: u.cookie, formData: fd });
    };
    const jpeg = bytesOf(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4);

    // HEIC from a phone: the models cannot read it directly, but the browser's JPEG copy is reviewed, and its metadata is read
    let r = await send(ascii('\0\0\0\x1cftypheic....mif1'), 'IMG_1.HEIC', '', jpeg);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.review.models.sort(), ['@cf/qwen/qwen3.8-27b', '@cf/zai-org/glm-5.3-flash']);
    assert.equal(r.body.review.aiLikelihood, 0.2);

    // no label at all, a TIFF, and no review copy: it is checked for metadata and says plainly the models could not look at it
    r = await send(bytesOf(0x49, 0x49, 0x2a, 0, 8, 0, 0, 0), 'scan', '', null);
    assert.equal(r.status, 200);
    assert.match(r.body.reviewError, /cannot read TIFF/);
    assert.equal(r.body.verdict, 'not_checked');

    // a plain JPEG sent without a review copy is reviewed from the file itself
    ai.calls.length = 0;
    r = await send(jpeg, 'a.jpg', 'image/jpeg', null);
    assert.equal(r.body.review.models.length, 2);
    assert.equal(ai.calls.length, 2);

    // a PDF is still not an image
    assert.equal((await send(ascii('%PDF-1.7 ....'), 'x.pdf', 'application/pdf', null)).status, 415);

    // one model down: the other review is used and the response says so
    const half = makeEnv({ ai: fakeAI((m) => (m.includes('glm') ? new Error('gone') : { response: { aiLikelihood: 40, indicators: [], reasoning: '' } })) });
    const u2 = await signUp(half);
    half.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u2.org.id);
    const fd = new FormData(); fd.append('file', new File([jpeg], 'a.jpg', { type: 'image/jpeg' }));
    const h = await api(half, 'detect', 'POST', { cookie: u2.cookie, formData: fd });
    assert.deepEqual([h.body.review.models, h.body.review.modelsFailed], [['@cf/qwen/qwen3.8-27b'], ['@cf/zai-org/glm-5.3-flash']]);

    // the two models far apart: the average is used and the disagreement is reported
    const split = makeEnv({ ai: fakeAI((m) => ({ response: { aiLikelihood: m.includes('qwen') ? 95 : 10, indicators: [], reasoning: '' } })) });
    const u3 = await signUp(split);
    split.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u3.org.id);
    const fd2 = new FormData(); fd2.append('file', new File([jpeg], 'a.jpg', { type: 'image/jpeg' }));
    const s = await api(split, 'detect', 'POST', { cookie: u3.cookie, formData: fd2 });
    assert.deepEqual([s.body.review.aiLikelihood, s.body.review.modelsDisagree, s.body.verdict], [0.525, true, 'inconclusive']);
});
