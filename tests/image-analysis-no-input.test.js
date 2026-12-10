import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('Image Analysis needs no input: no prompt box, it starts when the picture is chosen, and the button only repeats it', () => {
    assert.doesNotMatch(app, /image-analysis-prompt-input/);
    assert.match(app, /void handleImageAnalysis\(\); \/\/ straight to the analysis/);
    assert.match(app, /<button id="analyze-image-button" class="btn btn-outline" disabled>Analyze again<\/button>/);
    assert.match(app, /const prompt = IMAGE_ANALYSIS_PROMPT;/);
    const rep = fs.readFileSync(new URL('../image-report.ts', import.meta.url), 'utf8');
    for (const key of ['description', 'identifiedObjects', 'brandSafety', 'brandSafetyReasoning', 'textInImage', 'peopleAndSetting', 'riskChecks', 'suitableFor', 'avoidFor', 'recommendedActions', 'confidence', 'limitations']) assert.match(rep, new RegExp(`"${key}"`), key);
});

test('Image Analysis is in the Monitor menu, and the image authenticity check is re-enabled (IMAGE_CHECK)', () => {
    assert.match(app, /<li><a class="sub-nav-item" data-view="signal-image-analysis-view">Image Analysis<\/a><\/li>/);
    assert.match(fs.readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'), /"IMAGE_CHECK": "on"/);
});

test('every brand-safety rating has a badge colour, so white badge text is never on a pale background', () => {
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    for (const k of ['safe', 'neutral', 'high-risk']) assert.match(css, new RegExp(`\.compliance-card--${k} \.compliance-card__severity \{ background-color:`), k);
});
