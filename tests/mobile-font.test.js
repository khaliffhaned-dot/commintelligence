import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('phones get a smaller base font, and form fields stay 16px so iPhones do not zoom', () => {
    const i = css.lastIndexOf('@media (max-width: 768px) {\n    html { font-size: 14px; }');
    assert.ok(i > 0);
    const block = css.slice(i, css.indexOf('\n}\n', i));
    assert.match(block, /body \{ font-size: 1rem; \}/);
    assert.match(block, /input, select, textarea \{ font-size: 16px; \}/);
});
