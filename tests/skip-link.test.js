import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('landing page has a skip link that only shows when focused', () => {
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.match(html, /<a class="skip-link" href="#how">Skip to the content</a>/);
    assert.ok(html.includes('id="how"'));
    assert.match(css, /.skip-link:focus { left: 0.5rem;/);
});
