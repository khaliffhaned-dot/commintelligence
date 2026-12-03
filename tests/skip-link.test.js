import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('landing page has a skip link that only shows when focused', () => {
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.ok(html.includes('<a class="skip-link" href="#highlights">Skip to the content</a>'));
    assert.ok(html.includes('id="highlights"'), 'and the place it jumps to exists');
    assert.ok(css.includes('.skip-link:focus { left: 0.5rem;'));
    assert.ok(css.includes('.skip-link { position: absolute; left: -9999px;'));
});
