import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const A = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../app-a11y.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const fake = (attrs, tag = 'INPUT', options = []) => ({ tagName: tag, options, getAttribute: (k) => (k in attrs ? attrs[k] : null) });

test('an unlabelled field is named from its placeholder, then its title, its name, or the first option of a select', () => {
    assert.equal(A.fieldName(fake({ placeholder: 'Search by name' })), 'Search by name');
    assert.equal(A.fieldName(fake({ title: 'Sentiment' })), 'Sentiment');
    assert.equal(A.fieldName(fake({ name: 'language' })), 'language');
    assert.equal(A.fieldName(fake({}, 'SELECT', [{ textContent: ' All clients ' }])), 'All clients');
    assert.equal(A.fieldName(fake({})), '');
});

test('the app wires it in, with a skip link and a single h1 for the page title', () => {
    const app = read('../index.tsx');
    assert.ok(app.includes("import { initAppA11y } from './app-a11y';"));
    assert.ok(app.includes('initAppA11y(appRoot)'));
    assert.ok(app.includes('<a class="skip-link" href="#main-content">Skip to the content</a>'));
    assert.ok(app.includes('<h1 id="view-title">'));
});

test('the words printed beside a field name it, with spaces tidied and letters left alone', () => {
    const el = { previousElementSibling: { tagName: 'SPAN', textContent: '  Time   over the usual  ' }, parentElement: null };
    assert.equal(A.nearbyLabel(el), 'Time over the usual');
    const own = { previousElementSibling: null, parentElement: { childNodes: [{ nodeType: 3, textContent: ' At least   this many stories ' }], previousElementSibling: null } };
    assert.equal(A.nearbyLabel(own), 'At least this many stories');
});

test('a screen that could not load its data is recognised, and ordinary text is not', () => {
    for (const t of ['Topics could not be loaded: network error', 'Could not reach the server.', 'Summary unavailable.', 'Failed to load the clippings']) assert.equal(A.isLoadError(t), true, t);
    for (const t of ['No articles yet', 'Loading…', '', 'The map could not be loaded '.repeat(20)]) assert.equal(A.isLoadError(t), false, t);
});

test('the sidebar section headings (Intelligence, Team...) are readable: at least 4.5:1 on the light and dark sidebar', () => {
    const css = read('../index.css');
    const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    const dark = css.match(/^\.nav-group \{[^}]*?color: (#[0-9a-f]{6});/m)?.[1];
    const light = css.match(/^html\[data-theme="light"\] body #app-container \.nav-group \{ color: (#[0-9a-f]{6});/m)?.[1];
    assert.ok(dark && light, 'both heading colours are found in the stylesheet');
    assert.ok(ratio(dark, '#000000') >= 4.5, `dark: ${dark} is ${ratio(dark, '#000000').toFixed(2)}:1 on black`);
    assert.ok(ratio(light, '#ffffff') >= 4.5, `light: ${light} is ${ratio(light, '#ffffff').toFixed(2)}:1 on white`);
});
