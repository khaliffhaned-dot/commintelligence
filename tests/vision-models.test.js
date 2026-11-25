import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { loadImage, ImageError, askModels, visionModels, resetRetiredModels, VISION_MODEL_A, VISION_MODEL_B } from '../functions/_lib/vision-models.js';
import { sniffImageMime } from '../functions/_lib/imagetype.js';
import { parseForensic, mergeForensic, solid, CHECKLIST, FORENSIC_USER } from '../functions/_lib/forensic.js';
import { detectAIGenerated, detectObjects, captionImage, analyzeMedia } from '../functions/lib/vision.js';

const SECRET = 'cron-secret-0123456789abcdef-long';
const QWEN = '@cf/qwen/qwen3.8-27b', DEEPSEEK = '@cf/deepseek-ai/deepseek-v4.1-flash-1017', GLM = '@cf/zai-org/glm-5.3-flash';
const ALL = [QWEN, DEEPSEEK].sort();
const bytesOf = (...n) => new Uint8Array(n);
const PNG = bytesOf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0);
const dataUri = (bytes, mime = 'image/png') => `data:${mime};base64,${btoa(String.fromCharCode(...bytes))}`;
const ascii = (s) => new TextEncoder().encode(s);

beforeEach(() => resetRetiredModels()); // a model marked retired in one test must not leak into the next

/** A stand-in for env.AI that records every model it is asked for and answers per model. */
function fakeAI(answerFor) {
    const calls = [];
    return { calls, run: async (model, input) => { calls.push({ model, input }); const a = answerFor(model, input, calls.length); if (a instanceof Error) throw a; return a; } };
}
const forensic = (verdict, confidence = 80, findings = [], top = []) => ({ response: JSON.stringify({ verdict, confidence, findings, top_evidence: top }) });
const strong = (category = 'hands', region = 'left hand') => ({ category, observation: `${category} look wrong`, region, strength: 'strong' });

// ---- the models ----

test('the models are Qwen 3.8 27B and DeepSeek V4.1 Flash (GLM-5.3 Flash is retired), and each slot can be repointed without a code change', () => {
    assert.deepEqual(visionModels({}), [QWEN, DEEPSEEK]);
    assert.deepEqual([VISION_MODEL_A, VISION_MODEL_B], [QWEN, DEEPSEEK]);
    assert.deepEqual(visionModels({ AI_VISION_MODEL_B: '@cf/other/b', AI_VISION_MODEL_C: '@cf/other/c' }), [QWEN, '@cf/other/b', '@cf/other/c']);
});

test('askModels: every model gets the same image in the same request, `only` restricts it, and every answer comes back', async () => {
    const ai = fakeAI((m) => ({ response: `answer from ${m}` }));
    const r = await askModels({ AI: ai }, { prompt: 'what is this?', image: dataUri(PNG), task: 'vision.query' });
    assert.deepEqual(ai.calls.map((c) => c.model).sort(), ALL);
    for (const c of ai.calls) assert.equal(c.input.messages.at(-1).content[1].image_url.url.startsWith('data:image/png;base64,'), true);
    assert.deepEqual(r.answers.map((a) => a.model).sort(), ALL);
    assert.deepEqual(r.failed, []);
    ai.calls.length = 0;
    await askModels({ AI: ai }, { prompt: 'x', image: dataUri(PNG), only: [QWEN] });
    assert.deepEqual(ai.calls.map((c) => c.model), [QWEN]);
});

test('DeepSeek is asked to reason at low effort (it reasons at high by default); other models get no extra settings', async () => {
    const ai = fakeAI(() => ({ response: 'ok' }));
    await askModels({ AI: ai }, { prompt: 'x', image: dataUri(PNG) });
    const by = Object.fromEntries(ai.calls.map((c) => [c.model, c.input]));
    assert.equal(by[DEEPSEEK].reasoning_effort, 'low');
    assert.ok(!('reasoning_effort' in by[QWEN]));
});

test('askModels: a failing model leaves the other answering and is reported; all failing is an error', async () => {
    const one = fakeAI((m) => (m === DEEPSEEK ? new Error('rate limited: 3040') : { response: 'fine' }));
    const r = await askModels({ AI: one }, { prompt: 'x', image: dataUri(PNG) });
    assert.deepEqual([r.answers.length, r.failed.map((f) => f.model)], [1, [DEEPSEEK]]);
    assert.ok(!JSON.stringify(r).includes('rate limited'), 'provider error text is not passed on; only a short code is kept');
    await assert.rejects(askModels({ AI: fakeAI(() => new Error('down')) }, { prompt: 'x', image: dataUri(PNG) }), /No vision model/);
});

test('a retired model (GLM-5.3 Flash: HTTP 410, code 5028) is asked once, then skipped, and the others carry on', async () => {
    const env = (ai) => ({ AI: ai, AI_VISION_MODEL_C: GLM });
    const ai = fakeAI((m) => (m === GLM ? new Error('5028: model has been deprecated (410 Gone)') : { response: 'fine' }));
    const first = await askModels(env(ai), { prompt: 'x', image: dataUri(PNG) });
    assert.deepEqual([first.answers.length, first.failed.map((f) => [f.model, f.error])], [2, [[GLM, 'retired']]]);
    ai.calls.length = 0;
    const second = await askModels(env(ai), { prompt: 'x', image: dataUri(PNG) });
    assert.deepEqual(ai.calls.map((c) => c.model).sort(), ALL, 'no call is spent on the retired model');
    assert.deepEqual(second.failed.map((f) => [f.model, f.error]), [[GLM, 'retired']], 'and it is still reported');
    // an ordinary failure (busy, timeout) is NOT treated as retirement
    resetRetiredModels();
    const flaky = fakeAI((m) => (m === GLM ? new Error('capacity temporarily exceeded') : { response: 'fine' }));
    await askModels(env(flaky), { prompt: 'x', image: dataUri(PNG) });
    flaky.calls.length = 0;
    await askModels(env(flaky), { prompt: 'x', image: dataUri(PNG) });
    assert.ok(flaky.calls.some((c) => c.model === GLM), 'it is tried again next time');
});

test('askModels: reads OpenAI-style replies, replies with JSON in text, and replies that are already objects', async () => {
    const shapes = {
        [QWEN]: { choices: [{ message: { content: 'Here: ```json\n{"verdict":"Authentic"}\n```' } }] },
        [DEEPSEEK]: { response: { verdict: 'Authentic' } },
    };
    const r = await askModels({ AI: fakeAI((m) => shapes[m]) }, { prompt: 'x', image: dataUri(PNG), expectJson: true });
    assert.deepEqual(r.answers.map((a) => a.json.verdict), ['Authentic', 'Authentic']);
});

// ---- forensic review ----

test('the forensic checklist covers all seven areas and asks for located findings; it does not tell the model to assume the image is fake', () => {
    for (const area of ['HANDS AND FINGERS', 'FACES AND EYES', 'BACKGROUND', 'TEXT AND LOGOS', 'LIGHTING AND SHADOWS', 'OBJECTS AND GEOMETRY', 'TEXTURES']) assert.ok(CHECKLIST.includes(area), area);
    assert.ok(/hands/i.test(FORENSIC_USER) && /region/.test(FORENSIC_USER) && /at most 3 findings/.test(FORENSIC_USER), 'a short question that still asks for located findings');
    assert.ok(FORENSIC_USER.length < 1600, 'short: no long checklist to hold the models up');
    assert.doesNotMatch(FORENSIC_USER, /skeptical by default|assume the image (is|may be) (synthetic|fake)/i);
});

test('parseForensic: reads the schema, clamps and cleans it, and rejects a reply with no usable verdict', () => {
    const r = parseForensic({ verdict: 'Likely AI-generated', confidence: 140, findings: [{ category: 'hands', observation: 'six fingers', region: 'left hand', strength: 'STRONG' }, { observation: '' }, { observation: 'odd', strength: 'whatever' }], top_evidence: ['six fingers'] });
    assert.deepEqual([r.verdict, r.confidence, r.findings.length, r.findings[0].strength, r.findings[1].strength], ['Likely AI-generated', 100, 2, 'strong', 'weak']);
    for (const bad of [null, {}, { verdict: 'Maybe' }, 'text', []]) assert.equal(parseForensic(bad), null);
});

test('mergeForensic: a second look raises the verdict only with two solid findings (strong, with a region); an unsupported hunch changes nothing', () => {
    const first = parseForensic({ verdict: 'Likely authentic', confidence: 70, findings: [], top_evidence: [] });
    const hunch = parseForensic({ verdict: 'AI-generated', confidence: 90, findings: [{ observation: 'feels fake', region: '', strength: 'strong' }, { observation: 'odd skin', region: 'face', strength: 'weak' }] });
    assert.equal(mergeForensic(first, hunch).verdict, 'Likely authentic', 'no located strong findings: the verdict stays');
    assert.equal(mergeForensic(first, hunch).findings.length, 2, 'but the findings are kept for the reader');
    const real = parseForensic({ verdict: 'Likely AI-generated', confidence: 85, findings: [strong('hands'), strong('text', 'sign')] });
    assert.equal(mergeForensic(first, real).verdict, 'Likely AI-generated');
    assert.equal(solid(real.findings).length, 2);
    const one = parseForensic({ verdict: 'AI-generated', confidence: 99, findings: [strong('hands')] });
    assert.equal(mergeForensic(first, one).verdict, 'Likely authentic', 'one finding is not enough');
    const softer = parseForensic({ verdict: 'Likely authentic', confidence: 99, findings: [] });
    assert.equal(mergeForensic(parseForensic({ verdict: 'Likely AI-generated', confidence: 60, findings: [strong('hands')] }), softer).verdict, 'Likely AI-generated', 'a second look never lowers a verdict');
});

test('detectAIGenerated: agreement gives one verdict; wide disagreement gives Inconclusive; one model alone is low confidence', async () => {
    let r = await detectAIGenerated({ AI: fakeAI(() => forensic('AI-generated', 90, [strong()], ['six fingers'])) }, dataUri(PNG));
    assert.deepEqual([r.verdict, r.confidence, r.confidenceScore, r.disagreement, r.models.length], ['AI-generated', 'high', 90, false, 2]);
    assert.equal(r.findings[0].model !== undefined && r.findings.length, 2, 'findings are kept, tagged with the model that made them');
    assert.match(r.evidence, /six fingers/);
    r = await detectAIGenerated({ AI: fakeAI((m) => forensic(m === QWEN ? 'AI-generated' : 'Likely authentic', 80, [strong()])) }, dataUri(PNG));
    assert.deepEqual([r.verdict, r.confidence, r.disagreement], ['Inconclusive', 'low', true]);
    assert.equal(Object.keys(r.verdicts).length, 2, 'each model\'s own verdict is kept');
    r = await detectAIGenerated({ AI: fakeAI((m) => (m === QWEN ? forensic('Likely AI-generated', 70, [strong()]) : new Error('x'))) }, dataUri(PNG));
    assert.deepEqual([r.verdict, r.models.length, r.failedModels.length, r.confidence], ['Likely AI-generated', 1, 1, 'low']);
    await assert.rejects(detectAIGenerated({ AI: fakeAI(() => ({ response: 'no json at all' })) }, dataUri(PNG)), /usable verdict/);
});

test('detectAIGenerated: one fast pass, both models at once, no second look', async () => {
    const ai = fakeAI((m) => (m === QWEN ? forensic('AI-generated', 90, [strong(), strong('text', 'sign')]) : forensic('Likely authentic', 60, [])));
    const r = await detectAIGenerated({ AI: ai }, dataUri(PNG));
    assert.deepEqual(r.rechecked, []);
    assert.equal(ai.calls.filter((c) => c.model === QWEN).length, 1);
    assert.equal(ai.calls.filter((c) => c.model === DEEPSEEK).length, 1, 'the model that found nothing is not asked again');
    assert.equal(r.verdicts[DEEPSEEK], 'Likely authentic');
    assert.equal(r.disagreement, true, 'the two opinions are both shown when they differ');
});

test('a model that is too slow is left out after the time limit, and the other model\'s answer is still shown', async () => {
    const { askModels } = await import('../functions/_lib/vision-models.js');
    const ai = { calls: [], run: async (m) => { if (m === DEEPSEEK) return new Promise(() => {}); return { response: JSON.stringify({ ok: 1 }) }; } };
    const r = await askModels({ AI: ai }, { prompt: 'x', image: dataUri(PNG), task: 't', expectJson: true, timeoutMs: 50 });
    assert.deepEqual(r.answers.map((x) => x.model), [QWEN]);
    assert.deepEqual(r.failed.map((x) => [x.model, x.error]), [[DEEPSEEK, 'unavailable']]);
});

test('detectObjects: boxes come back as fractions of the image whether the model used 0-1 or a 0-1000 grid', async () => {
    const out = {
        [QWEN]: { response: { objects: [{ label: 'logo', bbox: [100, 200, 500, 600] }] } },
        [DEEPSEEK]: { response: { objects: [{ label: 'logo', bbox: [0.1, 0.2, 0.5, 0.6] }] } },
    };
    const r = await detectObjects({ AI: fakeAI((m) => out[m]) }, dataUri(PNG), 'logo');
    assert.deepEqual(r.objects[0], { label: 'logo', x_min: 0.1, y_min: 0.2, x_max: 0.5, y_max: 0.6 });
    assert.deepEqual(r.objectsByModel[DEEPSEEK][0], r.objects[0]);
});

test('analyzeMedia: every part uses all the models, and the result lists which answered', async () => {
    const ai = fakeAI(() => ({ response: JSON.stringify({ objects: [], verdict: 'Likely authentic', confidence: 40, findings: [], top_evidence: [] }) }));
    const r = await analyzeMedia({ AI: ai }, dataUri(PNG), { includeAICheck: true, customQuestion: 'Is there a person?' });
    assert.deepEqual([...r.modelsUsed].sort(), ALL);
    assert.ok(r.caption && r.aiCheck && r.customAnswer !== undefined);
    assert.ok(Array.isArray(r.aiCheck.findings) && r.aiCheck.confidenceScore !== undefined);
    assert.deepEqual([...new Set(ai.calls.map((c) => c.model))].sort(), ALL, 'only these models are used');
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
    const redirect = { ok: false, status: 302, headers: new Headers({ location: 'http://169.254.169.254/latest/meta-data' }), body: null };
    await assert.rejects(loadImage('https://images.example-news.com/r', { fetchFn: f({ 'https://images.example-news.com/r': redirect }) }), /not allowed/);
    const loop = { ok: false, status: 301, headers: new Headers({ location: 'https://images.example-news.com/r' }), body: null };
    await assert.rejects(loadImage('https://images.example-news.com/r', { fetchFn: f({ 'https://images.example-news.com/r': loop }) }), /redirects too many/);
    await assert.rejects(loadImage('https://images.example-news.com/h', { fetchFn: f({ 'https://images.example-news.com/h': img(ascii('<html>hi</html>'), { 'content-type': 'image/png' }) }) }), (e) => e.status === 415);
    await assert.rejects(loadImage('https://images.example-news.com/b', { maxBytes: 5, fetchFn: f({ 'https://images.example-news.com/b': img(PNG, { 'content-length': '999' }) }) }), (e) => e.status === 413);
    await assert.rejects(loadImage('https://images.example-news.com/c', { maxBytes: 5, fetchFn: f({ 'https://images.example-news.com/c': img(PNG) }) }), (e) => e.status === 413);
    await assert.rejects(loadImage('https://images.example-news.com/d', { fetchFn: f({ 'https://images.example-news.com/d': { ok: false, status: 404, headers: new Headers(), body: null } }) }), (e) => e.status === 502);
});

// ---- the two modules end to end ----

test('/api/vision/analyze: any image type in, every model used, models reported', async () => {
    const ai = fakeAI(() => ({ response: 'a bitmap picture' }));
    const env = makeEnv({ ai, extra: { CRON_SECRET: SECRET } });
    const r = await api(env, 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}`, 'X-Requested-With': '' }, body: { image: dataUri(ascii('BM....\0\0\0\0'), 'image/bmp'), mode: 'caption' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([...r.body.models].sort(), ALL);
    assert.equal(r.body.result.caption, 'a bitmap picture');
    assert.ok(ai.calls.every((c) => c.input.messages.at(-1).content[1].image_url.url.startsWith('data:image/bmp;base64,')), 'the models received the picture, with its real type');
    const stored = env.sql.prepare('SELECT image_source, model FROM vision_analyses').get();
    assert.equal(stored.image_source, 'data-uri', 'the image itself is never stored');
    for (const m of ['qwen3.8-27b', 'deepseek-v4.1-flash-1017']) assert.ok(stored.model.includes(m), m);

    const notImage = await api(env, 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}` }, body: { image: dataUri(ascii('%PDF-1.4 ....'), 'image/png') } });
    assert.equal(notImage.status, 415);
    const internal = await api(env, 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}` }, body: { image: 'http://169.254.169.254/x' } });
    assert.equal(internal.status, 400);
    const down = makeEnv({ ai: fakeAI(() => new Error('down')), extra: { CRON_SECRET: SECRET } });
    const failed = await api(down, 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}` }, body: { image: dataUri(PNG), mode: 'caption' } });
    assert.equal(failed.status, 500);

    // the AI check returns the structured findings
    const checked = await api(makeEnv({ ai: fakeAI(() => forensic('Likely AI-generated', 75, [strong(), strong('text', 'sign')], ['six fingers'])), extra: { CRON_SECRET: SECRET } }), 'vision/analyze', 'POST', { headers: { Authorization: `Bearer ${SECRET}` }, body: { image: dataUri(PNG), mode: 'ai_check' } });
    assert.equal(checked.status, 200, JSON.stringify(checked.body));
    assert.deepEqual([checked.body.result.verdict, checked.body.result.confidenceScore, checked.body.result.findings.length > 0], ['Likely AI-generated', 75, true]);
});

test('/api/detect: any image type is checked (by its bytes, not its label), and every model reviews it', async () => {
    const ai = fakeAI(() => forensic('Likely authentic', [], 70));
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

    let r = await send(ascii('\0\0\0\x1cftypheic....mif1'), 'IMG_1.HEIC', '', jpeg);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.review.models, ['r1', 'r2']);
    assert.equal(r.body.review.aiLikelihood, 0.25);
    assert.doesNotMatch(JSON.stringify(r.body), /qwen|deepseek|llama|glm|@cf\//i, 'the response names no model');
    assert.match(ai.calls[0].input.messages[1].content[0].text, /Is this image AI-generated or manipulated\?/, 'the models are asked one short question');

    r = await send(bytesOf(0x49, 0x49, 0x2a, 0, 8, 0, 0, 0), 'scan', '', null);
    assert.equal(r.status, 200);
    assert.match(r.body.reviewError, /cannot read TIFF/);
    assert.equal(r.body.verdict, 'not_checked');

    ai.calls.length = 0;
    r = await send(jpeg, 'a.jpg', 'image/jpeg', null);
    assert.equal(r.body.review.models.length, 2);
    assert.equal(ai.calls.length, 2, 'one review from each model, and no second look');

    assert.equal((await send(ascii('%PDF-1.7 ....'), 'x.pdf', 'application/pdf', null)).status, 415);

    // DeepSeek busy: Qwen alone answers, and the response says what happened
    const half = makeEnv({ ai: fakeAI((m) => (m === QWEN ? forensic('Likely authentic', [], 60) : new Error('busy'))) });
    const u2 = await signUp(half);
    half.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u2.org.id);
    const fd = new FormData(); fd.append('file', new File([jpeg], 'a.jpg', { type: 'image/jpeg' }));
    const h = await api(half, 'detect', 'POST', { cookie: u2.cookie, formData: fd });
    assert.deepEqual([h.body.review.models, h.body.review.modelsFailed], [['r1'], ['r2']]);

    // the models far apart: the average is used and the disagreement is reported
    const split = makeEnv({ ai: fakeAI((m) => (m === QWEN ? forensic('AI-generated', 95, [strong(), strong('text', 'sign')]) : forensic('Likely authentic', [], 60))) });
    const u3 = await signUp(split);
    split.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u3.org.id);
    const fd2 = new FormData(); fd2.append('file', new File([jpeg], 'a.jpg', { type: 'image/jpeg' }));
    const s = await api(split, 'detect', 'POST', { cookie: u3.cookie, formData: fd2 });
    assert.deepEqual([s.body.review.aiLikelihood, s.body.review.modelsDisagree, s.body.verdict], [0.5, true, 'inconclusive']);
});

test('parseForensic: things that look fine are not findings, and a suspicious verdict with no defect behind it is shown as Inconclusive', () => {
    const r = parseForensic({ verdict: 'Likely AI-generated', confidence: 80, findings: [{ category: 'hands', observation: 'The hands are positioned naturally and are not overly symmetrical.', region: 'bottom left', strength: 'strong' }, 'faces look consistent'], top_evidence: ['A watermark suggests a broadcast screenshot.', 'The image quality is high.'] });
    assert.deepEqual([r.findings.length, r.evidence.length, r.verdict], [0, 0, 'Inconclusive']);
    const real = parseForensic({ verdict: 'AI-generated', confidence: 90, findings: [{ category: 'hands', observation: 'Right hand has six fingers', region: 'right hand', strength: 'strong' }], top_evidence: ['Six fingers on the right hand'] });
    assert.deepEqual([real.findings.length, real.evidence.length, real.verdict], [1, 1, 'AI-generated']);
});
