import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const M = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../mobile-nav.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const css = read('../index.css'), tsx = read('../index.tsx'), nav = read('../mobile-nav.ts');

test('drawer state: closed and inert on a phone, open only when asked, and a wide screen is never open or inert', () => {
    assert.deepEqual(M.navState(true, false), { open: false, inert: true, expanded: false, label: 'Open menu' });
    assert.deepEqual(M.navState(true, true), { open: true, inert: false, expanded: true, label: 'Close menu' });
    assert.deepEqual(M.navState(false, true), { open: false, inert: false, expanded: false, label: 'Open menu' });
    assert.deepEqual(M.navState(false, false), { open: false, inert: false, expanded: false, label: 'Open menu' });
    assert.equal(M.MOBILE_QUERY, '(max-width: 768px)');
});

test('on a phone the menu is a drawer that can reach every screen: the old icon strip that hid all sub-menu items is gone', () => {
    const block = css.slice(css.indexOf('/* The menu button and the dim layer'), css.indexOf('/* Measure: tables */'));
    assert.match(block, /\.sidebar \{ position: fixed;[^}]*transform: translateX\(-100%\);/);
    assert.match(block, /body\.nav-open \.sidebar \{ transform: translateX\(0\);/);
    assert.match(block, /\.nav-toggle \{ display: inline-flex;/);
    assert.match(block, /\.nav-item, \.sub-nav-item \{ min-height: 44px;/, 'comfortable touch targets');
    assert.match(block, /input, select, textarea \{ font-size: 16px; \}/, 'no zoom when a field is tapped');
    assert.match(block, /prefers-reduced-motion: reduce\) \{ \.sidebar, \.nav-backdrop \{ transition: none; \}/);
    assert.doesNotMatch(css, /\.sidebar:not\(\.collapsed\) \.sub-nav-list \{ display: none; \}/, 'sub-menus are never hidden');
    assert.doesNotMatch(css, /\.sidebar \{ width: 80px;/);
    assert.match(css, /\.nav-toggle, \.nav-backdrop \{ display: none; \}/, 'neither exists on a wide screen');
});

test('wiring: a menu button in the header, a backdrop beside the sidebar, wired once; Escape, the backdrop and choosing a screen all close it; the closed drawer is inert', () => {
    assert.match(tsx, /import \{ initMobileNav \} from '\.\/mobile-nav';/);
    assert.match(tsx, /<div class="nav-backdrop" id="nav-backdrop" aria-hidden="true"><\/div>\s*<aside class="sidebar" id="sidebar">/);
    assert.match(tsx, /<header class="header">\s*<button type="button" id="nav-toggle" class="btn btn--icon nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="sidebar">/);
    assert.match(tsx, /function setupEventListeners\(\) \{\s*initMobileNav\(\);/);
    assert.match(nav, /sidebar\.dataset\.navWired === '1'/, 'wired once');
    assert.match(nav, /e\.key === 'Escape' && open/);
    assert.match(nav, /backdrop\?\.addEventListener\('click', \(\) => setOpen\(false\)\)/);
    assert.match(nav, /closest\('\.sub-nav-item'\)/);
    assert.match(nav, /\.inert = s\.inert/);
    assert.match(nav, /if \(!mq\.matches\) open = false;/, 'growing past a phone width closes it');
});

test('the rest of the phone layout: a header that fits, a stacked page header, scrolling tables and modals that fit the screen', () => {
    const block = css.slice(css.indexOf('/* The menu button and the dim layer'), css.indexOf('/* Measure: tables */'));
    for (const t of [/\.header h2 \{[^}]*text-overflow: ellipsis;/, /\.view-header \{ flex-direction: column;/, /\.card__body:has\(> \.measure-table\) \{ overflow-x: auto; \}/, /\.modal \{ width: calc\(100% - 1\.5rem\); max-height: 90vh;/, /\.main-content \{ padding: 1rem 0\.75rem; \}/]) assert.match(block, t);
});
