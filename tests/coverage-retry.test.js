import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('every read tries once more after a passing server error, and a write is never repeated', () => {
    const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const fn = app.slice(app.indexOf('async function apiFetch'), app.indexOf('/**\n * Shrinks a photo'));
    assert.match(fn, /\(init\.method \|\| 'GET'\)\.toUpperCase\(\) === 'GET' && \[500, 502, 503, 504\]\.includes\(res\.status\)/);
    assert.equal((fn.match(/send\(\)/g) || []).length, 2, 'one first try and one retry');
});
