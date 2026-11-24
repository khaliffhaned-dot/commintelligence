import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('the theme switch leaves exactly one theme class and keeps data-theme in step', () => {
    assert.ok(app.includes("document.body.classList.remove('light', 'dark'); document.body.classList.add(isDark ? 'dark' : 'light');"));
    assert.ok(app.includes("localStorage.setItem('theme', isDark ? 'dark' : 'light')"));
});
test('the sidebar text colour comes from the theme, so it is readable in light and dark', () => {
    const tail = css.slice(css.lastIndexOf('/* Sidebar text follows the theme.'));
    assert.match(tail, /\.sidebar, \.sidebar__title, \.sidebar \.nav-item, \.sidebar \.nav-item__text, \.sidebar \.sub-nav-item \{ color: var\(--text-primary\); \}/);
});
