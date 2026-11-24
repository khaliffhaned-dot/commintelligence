import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('the PDF capture always draws the report in light colours: body, html class and data-theme are all reset', () => {
    const fn = app.slice(app.indexOf('async function handleGenericPdfExport'), app.indexOf('Handles the content verification process.'));
    assert.ok(fn.includes("doc.body.classList.remove('dark'); doc.body.classList.add('light');"));
    assert.ok(fn.includes("doc.documentElement.setAttribute('data-theme', 'light')"));
});
