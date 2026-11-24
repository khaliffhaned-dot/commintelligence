import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('the feed screen has a plain-language search that shows how the request was understood, and can be dictated', () => {
    assert.ok(app.includes('id="nl-query" data-voice'), 'the box is a voice field');
    assert.ok(app.includes("apiFetch('/api/nl-search'"));
    assert.ok(app.includes('<strong>Understood as:</strong>'), 'the reading is shown before the results');
    assert.ok(app.includes('wireNlSearch(container);'));
    assert.ok(app.includes('read by simple rules'), 'and it says when the AI was not used');
});
