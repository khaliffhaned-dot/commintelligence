import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

// The results view lives inside index.tsx, so this test cuts the helper functions out of the real file and runs them as written.
const src = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const a = src.indexOf('// --- Image Authenticity Check: the multi-model forensic result ---');
const b = src.indexOf('async function handleDeepfakeDetection()');
assert.ok(a > 0 && b > a, 'the helper block is in index.tsx');
const code = transformSync(
    `const escapeHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');\n${src.slice(a, b)}\nexport { forensicViewHtml, forensicBanner, FORENSIC_AREAS };`,
    { loader: 'ts', format: 'esm' },
).code;
const { forensicViewHtml, forensicBanner, FORENSIC_AREAS } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const QWEN = '@cf/qwen/qwen3.8-27b', DEEPSEEK = '@cf/deepseek-ai/deepseek-v4.1-flash-1017';
const f = (category, observation, region, strength, model = QWEN) => ({ category, observation, region, strength, model });
const base = (extra = {}) => ({
    verdict: 'Likely AI-generated', confidence: 'medium', confidenceScore: 70,
    findings: [f('hands', 'Six fingers on one hand', 'woman on the right, clasped hands', 'strong'), f('hands', 'Fingers merge with the cup', 'left hand', 'weak', DEEPSEEK), f('text', 'Warped lettering', 'shop sign', 'strong', DEEPSEEK)],
    evidence: 'Six fingers on one hand\nWarped lettering', disagreement: false,
    perModel: { [QWEN]: { verdict: 'Likely AI-generated', confidence: 72 }, [DEEPSEEK]: { verdict: 'Likely AI-generated', confidence: 68 } },
    failed: [], rechecked: [], models: [QWEN, DEEPSEEK], ...extra,
});

test('agreement: one verdict badge with its confidence, one chip per model, the evidence list and the models used', () => {
    const html = forensicViewHtml(base());
    assert.match(html, /fx-badge--warn">Likely AI-generated</);
    assert.match(html, /medium confidence/);
    assert.match(html, /Reviewer A \u00b7 Likely AI-generated/);
    assert.match(html, /Reviewer B \u00b7 Likely AI-generated/);
    assert.match(html, /Top evidence/);
    assert.match(html, /Reviewed independently by 2 AI models\./);
    assert.doesNotMatch(html, /disagreed|Only one model/);
});

test('findings: grouped by area with region and strength; areas with none are listed as checked and clean; the section is open by default', () => {
    const html = forensicViewHtml(base());
    assert.match(html, /<details class="fx-findings" open><summary>Findings \(3\)<\/summary>/);
    assert.match(html, /<h5>Hands and fingers<\/h5>/);
    assert.match(html, /<h5>Text and logos<\/h5>/);
    assert.doesNotMatch(html, /<h5>Faces and eyes<\/h5>/, 'an area with no findings gets no heading');
    assert.match(html, /Where: woman on the right, clasped hands/);
    assert.match(html, /fx-strength--strong">strong/);
    assert.match(html, /fx-strength--weak">weak/);
    assert.match(html, /No findings in: faces and eyes, background, lighting and shadows, objects and geometry, textures\./);
    assert.match(html, /seen by Reviewer B/, 'with two reviewers, each finding says which one saw it');
});

test('disagreement: the note says treat as inconclusive, and each model\'s verdict and findings are still shown', () => {
    const html = forensicViewHtml(base({ verdict: 'Inconclusive', confidence: 'low', disagreement: true, perModel: { [QWEN]: { verdict: 'AI-generated', confidence: 90 }, [DEEPSEEK]: { verdict: 'Likely authentic', confidence: 60 } } }));
    assert.match(html, /fx-badge--grey">Inconclusive</);
    assert.match(html, /low confidence/);
    assert.match(html, /The reviewers disagreed, so treat this as inconclusive/);
    assert.match(html, /fx-chip--danger"[^>]*>Reviewer A \u00b7 AI-generated/);
    assert.match(html, /fx-chip--ok"[^>]*>Reviewer B \u00b7 Likely authentic/);
    assert.match(html, /Findings \(3\)/);
});

test('one model missing: a muted chip for it, low confidence, and the "only one model responded" note', () => {
    const html = forensicViewHtml(base({ confidence: 'low', models: [QWEN], perModel: { [QWEN]: { verdict: 'Likely AI-generated', confidence: 72 } }, failed: [{ model: DEEPSEEK, error: 'unavailable' }] }));
    assert.match(html, /fx-chip--muted"[^>]*>Reviewer B \u00b7 unavailable/);
    assert.match(html, /low confidence/);
    assert.match(html, /Only one model responded; confidence reduced\./);
    assert.match(html, /Reviewed independently by 1 AI model\./);
    assert.doesNotMatch(html, /seen by/, 'with one model there is no need to say who saw what');
    const retired = forensicViewHtml(base({ models: [QWEN], perModel: { [QWEN]: { verdict: 'Inconclusive', confidence: 50 } }, failed: [{ model: '@cf/zai-org/glm-5.3-flash', error: 'retired' }] }));
    assert.match(retired, /Reviewer B \u00b7 unavailable/, 'a retired model looks like any other missing reviewer');
    assert.doesNotMatch(retired, /retired|glm/i);
});

test('nothing located: a neutral "no AI-generation artifacts located", never "verified" or "authentic", and the not-proof sentence is there', () => {
    const clean = base({ verdict: 'Likely authentic', confidence: 'medium', findings: [], evidence: 'No structured findings returned.', perModel: { [QWEN]: { verdict: 'Likely authentic', confidence: 70 }, [DEEPSEEK]: { verdict: 'Likely authentic', confidence: 65 } } });
    const html = forensicViewHtml(clean);
    assert.match(html, /No AI-generation artifacts located/);
    assert.doesNotMatch(html, /<details/, 'nothing to collapse');
    assert.doesNotMatch(html, /Top evidence/, 'the placeholder text is not shown as evidence');
    assert.match(html, /An AI opinion, not proof/);
    assert.match(html, /a clean result doesn\u2019t mean the image is real/);
    assert.match(html, /Check Content Credentials for stronger provenance evidence/);
    const banner = forensicBanner(clean, {});
    assert.equal(banner.tone, 'neutral', 'not a green "verified real"');
    assert.match(banner.title, /No AI-generation artifacts located/);
    assert.match(banner.text, /no camera or Content Credentials data/);
    assert.match(forensicBanner(clean, { camera: true }).text, /metadata can be copied or forged/);
});

test('wording: always an opinion, never "fake" or certainty; red only for the strongest verdict', () => {
    for (const verdict of ['AI-generated', 'Likely AI-generated', 'Inconclusive', 'Likely authentic']) {
        const fx = base({ verdict });
        const text = forensicViewHtml(fx) + JSON.stringify(forensicBanner(fx, {}));
        assert.doesNotMatch(text, /\bfake\b|certain(ly)?\b|definitely|proves?\b(?! the image)/i, verdict);
        assert.match(forensicViewHtml(fx), /An AI opinion, not proof/);
    }
    assert.equal(forensicBanner(base({ verdict: 'AI-generated' }), {}).tone, 'high');
    assert.equal(forensicBanner(base({ verdict: 'Likely AI-generated' }), {}).tone, 'medium');
    assert.equal(forensicBanner(base({ verdict: 'Inconclusive' }), {}).tone, 'neutral');
});

test('untrusted text is escaped, and a finding with an unknown area goes under "Other"', () => {
    const html = forensicViewHtml(base({ findings: [f('whatever', '<img src=x onerror=alert(1)>', '<b>here</b>', 'strong')], evidence: '<script>x</script>' }));
    assert.doesNotMatch(html, /<img src=x|<script>|<b>here/);
    assert.match(html, /<h5>Other<\/h5>/);
    assert.equal(FORENSIC_AREAS.length, 8);
});

test('no screen names the AI that did the work: reviewers are A and B, the footer gives a count, and no product or provider appears', () => {
    const everything = [
        base(), base({ verdict: 'Inconclusive', disagreement: true }), base({ failed: [{ model: '@cf/zai-org/glm-5.3-flash', error: 'retired' }] }),
        base({ verdict: 'Likely authentic', findings: [], evidence: 'No structured findings returned.' }),
    ].map((fx) => forensicViewHtml(fx) + JSON.stringify(forensicBanner(fx, {}))).join('\n');
    assert.doesNotMatch(everything, /qwen|deepseek|llama|glm|gemma|moondream|cloudflare|workers ai|alibaba|meta\b|@cf\//i);
    assert.match(everything, /Reviewer A/);
});

test('the rest of the app does not say which AI model does what either (methodology page included)', () => {
    const ui = (src + '\n' + fs.readFileSync(new URL('../src/screens/Methodology.tsx', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.doesNotMatch(ui, /Llama 3\.3|Llama 3\.2|Workers AI model|\(Llama/);
    assert.match(ui, /an AI model assigns sector, sentiment, audience and risk/);
});

test('the third reviewer is set in the config, and the result says how three reviewers split', () => {
    const wr = fs.readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
    assert.match(wr, /"AI_VISION_MODEL_B": "@cf\/mistralai\/mistral-small-3.1-24b-instruct"/);
    assert.match(wr, /"AI_VISION_MODEL_C": "@cf\/thinkingmachines\/inkling-2-small"/);
    const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.match(tsx, /lean \$\{ai > real \? 'AI-generated' : 'authentic'\}/);
    assert.match(tsx, /reviewers responded; confidence reduced/);
});
