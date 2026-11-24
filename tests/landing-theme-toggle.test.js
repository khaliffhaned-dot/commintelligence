import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('the landing theme switch has exactly one handler, so one click changes the theme once', () => {
    const btn = html.match(/<button[^>]*id="theme-toggle"[^>]*>/)[0];
    assert.doesNotMatch(btn, /onclick=/, 'no inline handler on top of the listener');
    assert.equal((html.match(/addEventListener\("click", function \(e\) \{\s*e\.preventDefault\(\);\s*e\.stopPropagation\(\);/g) || []).length, 1, 'one bound listener');
});
test('the landing page and the app share one saved theme choice', () => {
    assert.ok(html.includes('localStorage.setItem(key, theme); localStorage.setItem("theme", theme);'));
    assert.ok(html.includes('localStorage.getItem(key) || localStorage.getItem("theme")'));
});
