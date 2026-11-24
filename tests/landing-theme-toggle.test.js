import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const script = fs.readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = page + '\n' + script;
test('the landing theme switch has exactly one handler, so one click changes the theme once', () => {
    const btn = html.match(/<button[^>]*id="theme-toggle"[^>]*>/)[0];
    assert.doesNotMatch(btn, /onclick=/, 'no inline handler on top of the listener');
    assert.equal((html.match(/addEventListener\("click", function \(e\) \{\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);/g) || []).length, 1, 'one bound listener');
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
