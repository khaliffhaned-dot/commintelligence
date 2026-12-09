import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { forensicReview, BACKUP_REVIEWERS } from '../functions/_lib/forensic.js';
import { resetRetiredModels } from '../functions/_lib/vision-models.js';

const QWEN = '@cf/qwen/qwen3.8-27b', DEEPSEEK = '@cf/deepseek-ai/deepseek-v4.1-flash-1017';
const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const say = (verdict, findings = [], confidence = 70) => ({ response: JSON.stringify({ verdict, confidence, findings, top_evidence: findings.map((f) => f.observation) }) });
const weak = { category: 'hands', observation: 'Fingers on the microphone are blurred together', region: 'centre', strength: 'weak' };
const envWith = (answer) => { const calls = []; return { calls, env: { AI: { run: async (model) => { calls.push(model); const a = answer(model); if (a instanceof Error) throw a; return a; } } } }; };

beforeEach(() => resetRetiredModels());

test('a split review is Inconclusive, never "Likely authentic": one reviewer saw a defect, the other saw none', async () => {
    const { env } = envWith((m) => (m === QWEN ? say('Inconclusive', [weak], 55) : say('Likely authentic', [], 70)));
    const r = await forensicReview(env, IMG);
    assert.equal(r.verdict, 'Inconclusive');
});

test('"Likely authentic" needs at least two reviewers, all saying authentic, with no defect pointed to', async () => {
    const both = await forensicReview(envWith(() => say('Likely authentic')).env, IMG);
    assert.equal(both.verdict, 'Likely authentic');
    const withFinding = await forensicReview(envWith((m) => say('Likely authentic', m === QWEN ? [weak] : [])).env, IMG);
    assert.equal(withFinding.verdict, 'Inconclusive', 'a defect from any reviewer blocks "authentic"');
    resetRetiredModels();
    const alone = await forensicReview(envWith((m) => (m === QWEN ? say('Likely authentic') : new Error('busy'))).env, IMG);
    assert.equal(alone.verdict, 'Inconclusive', 'one reviewer alone cannot clear an image');
    assert.equal(alone.confidence, 'low');
});

test('a reviewer that answers without a usable verdict is replaced by a backup, and only what is still missing is reported', async () => {
    const strong = [{ ...weak, strength: 'strong', region: 'hands' }, { category: 'text', observation: 'Ticker letters melt', region: 'bottom', strength: 'strong' }];
    const { env, calls } = envWith((m) => (m === DEEPSEEK ? { response: 'I cannot judge this.' } : say('Likely AI-generated', strong, 80)));
    const r = await forensicReview(env, IMG);
    assert.ok(calls.includes(BACKUP_REVIEWERS[0]), 'the first backup was asked');
    assert.ok(r.models.includes(BACKUP_REVIEWERS[0]), 'and its opinion counts');
    assert.equal(r.failed.length, 0, 'the unreadable reply was replaced, so nothing is reported missing');
});

test('PDF export: modern colour values become rgba by painting a pixel, and the fix beats !important rules', () => {
    const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    const fn = tsx.slice(tsx.indexOf('function flattenModernColors'), tsx.indexOf('interface Client'));
    assert.ok(fn.includes('const MODERN = /(?:color|oklch|oklab|lch|lab|hwb)' + String.fromCharCode(92) + '('), 'the pattern keeps its backslashes');
    assert.match(fn, /getImageData\(0, 0, 1, 1\)/, 'the colour is read back from a painted pixel');
    assert.match(fn, /setProperty\(k, fix\(v\), 'important'\)/);
});

test('the vote asks all three configured models once each for one image, and the result keeps each answer and the split', async () => {
    const MISTRAL = '@cf/mistralai/mistral-small-3.1-24b-instruct', INKLING = '@cf/thinkingmachines/inkling-2-small';
    const { env, calls } = envWith((m) => (m === QWEN ? say('AI-generated', [], 90) : m === MISTRAL ? say('Likely authentic', [], 60) : say('Likely AI-generated', [], 70)));
    env.AI_VISION_MODEL_B = MISTRAL; env.AI_VISION_MODEL_C = INKLING;
    const r = await forensicReview(env, IMG);
    assert.deepEqual([...calls].sort(), [QWEN, MISTRAL, INKLING].sort(), 'each model once, no more');
    assert.equal(Object.keys(r.perModel).length, 3);
    assert.equal(r.perModel[MISTRAL].verdict, 'Likely authentic', 'each model keeps its own answer'); assert.ok(r.perModel[INKLING] && r.perModel[QWEN]);
});

test('the vote lives behind /api/detect, which IMAGE_CHECK=on opens (when it is off, Mistral and Inkling show zero usage)', () => {
    const wr = fs.readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
    assert.match(wr, /"IMAGE_CHECK": "on"/);
    const detect = fs.readFileSync(new URL('../functions/api/detect.js', import.meta.url), 'utf8');
    assert.match(detect, /if \(!imageCheckEnabled\(env\)\) return json\(/);
});
