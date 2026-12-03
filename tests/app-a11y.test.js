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
