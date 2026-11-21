import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('Image Analysis needs no input: no prompt box, it starts when the picture is chosen, and the button only repeats it', () => {
    assert.doesNotMatch(app, /image-analysis-prompt-input/);
    assert.match(app, /void handleImageAnalysis\(\); \/\/ straight to the analysis/);
    assert.match(app, /<button id="analyze-image-button" class="btn btn--secondary" disabled>Analyze again<\/button>/);
    assert.match(app, /"Briefly describe what you see, name the key objects, and assess brand safety\."/);
});
