import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const shell = css.slice(css.lastIndexOf('App shell, Apple-style.'));

test('the header can never push the theme switch off the screen: it gives up labels first, and the switch is fixed-size and last', () => {
    assert.ok(shell.includes('#theme-toggle-button { order: 99; width: 36px; height: 36px;'));
    assert.ok(shell.includes('.header__actions > * { flex: 0 0 auto; }'), 'nothing in the toolbar shrinks except the client switcher');
    assert.ok(shell.includes('.header__actions > #client-switcher-container { flex: 0 1 auto; min-width: 0; }'));
    assert.match(shell, /@media \(max-width: 1320px\) \{[^}]*\.palette-button kbd[^}]*\.user-menu__who[^}]*display: none/s, 'the shortcut hint and the user name go first');
    assert.match(shell, /@media \(max-width: 1120px\) \{[\s\S]*\.palette-button > span \{ display: none; \}[\s\S]*\.client-switcher__info/, 'then the labels collapse to icons');
});

test('the shell is Apple-style: frosted toolbar and sidebar, tinted rounded selection, large titles, rounded cards, inset fields, segmented switch', () => {
    for (const must of ['backdrop-filter: saturate(180%) blur(22px)', 'border-radius: 10px', 'color-mix(in srgb, var(--app-accent) 14%, transparent)', 'clamp(1.7rem, 3vw, 2.2rem)', '--shell-radius: 20px', 'border-radius: 12px; background: var(--surface-light)', '.toggle-group { display: inline-flex', 'border-radius: 24px']) assert.ok(shell.includes(must), must);
    assert.match(shell, /prefers-reduced-motion: reduce/, 'motion stops for people who ask');
});

test('the "Ask your documents" box takes the width of its row', () => {
    assert.ok(css.includes('#rag-query { flex: 1 1 auto; min-width: 0; width: 100%; }'));
});
