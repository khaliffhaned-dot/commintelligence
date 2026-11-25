import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const script = fs.readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = page + '\n' + script;
test('the landing page is light only: no theme switch on it, and it is drawn light without touching the saved choice', () => {
    assert.doesNotMatch(page, /id="theme-toggle"/);
    assert.match(script, /apply\("light", false\)/);
    assert.match(script, /keep !== false/);
});

test('the landing page and the app share one saved theme choice', () => {
    assert.ok(html.includes('localStorage.setItem(key, theme); localStorage.setItem("theme", theme);'));
    assert.ok(html.includes('localStorage.getItem(key) || localStorage.getItem("theme")'));
});

test('the theme script is an external file, because the CSP blocks inline scripts', () => {
    assert.ok(page.includes('<script src="/theme.js"></script>'));
    assert.doesNotMatch(page, /<script>/, 'no inline script block in index.html');
    const csp = fs.readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').match(/script-src[^;]*/)[0];
    assert.doesNotMatch(csp, /unsafe-inline/);
});
