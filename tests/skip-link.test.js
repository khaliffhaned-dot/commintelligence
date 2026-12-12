import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('the landing skip link goes to the main content and that content can take focus', () => {
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.ok(html.includes('<a class="skip-link" href="#landing-main">Skip to the content</a>'));
    assert.ok(html.includes('<main class="landing-hero lp-hero" id="landing-main" tabindex="-1">'), 'the landing main content exists and can take focus');
    assert.ok(html.includes('id="product"'), 'the product section still exists for the other links');
    assert.ok(app.includes('<a class="skip-link" href="#main-content">Skip to the content</a>'), 'the app skip link goes to the main content');
    assert.ok(app.includes('<main class="main-content" id="main-content" tabindex="-1" aria-label="Main content">'), 'the app main content exists and can take focus');
    assert.ok(css.includes('.skip-link:focus { left: 0.5rem;'), 'the link shows on focus');
    assert.ok(css.includes('.skip-link { position: absolute; left: -9999px;'), 'the link is hidden before focus');
});
