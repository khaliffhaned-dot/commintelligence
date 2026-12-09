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
    assert.match(tsx, /<div class="nav-backdrop" id="nav-backdrop" aria-hidden="true"><\/div>\s*<aside class="sidebar" id="sidebar" aria-label="Side navigation">/);
    assert.match(tsx, /<header class="header">\s*<button type="button" id="nav-toggle" class="btn btn-ghost btn-sm btn-square nav-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="sidebar">/);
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

test('every screen fits a phone: wide grids shrink to the screen, hover-only controls are visible on touch, tap targets are big enough, and the account controls live in the menu drawer', () => {
    // no grid asks for a column wider than a phone without a way to shrink
    for (const sel of ['features-grid', 'clients-grid', 'insights-grid', 'coalition-detail-grid', 'signal-feed-grid', 'principles-grid', 'pf-grid', 'vgrid', 'cgrid']) {
        const line = css.split('\n').find((l) => l.startsWith('.' + sel + ' {'));
        assert.ok(line, sel + ' exists');
        assert.match(line, /minmax\(min\(\d+(px|rem), 100%\), 1fr\)/, sel + ' shrinks to the screen');
    }
    assert.doesNotMatch(css, /grid-template-columns: repeat\(auto-(fit|fill), minmax\([3-9]\d\dpx, 1fr\)\)/, 'no bare wide column minimum is left');
    assert.match(tsx, /minmax\(min\(260px,100%\),1fr\)/, 'the inline grids shrink too');
    assert.match(css, /\.client-card:focus-within \.client-card__actions, \.logo-uploader__preview:focus-within \.logo-uploader__remove-btn \{ opacity: 1; \}/);
    assert.match(css, /@media \(hover: none\) \{\s*\.client-card__actions, \.logo-uploader__remove-btn \{ opacity: 1; \}/, 'edit and delete are visible without hover');
    assert.match(css, /@media \(hover: none\), \(max-width: 768px\) \{\s*\.link-button \{ display: inline-flex; align-items: center; min-height: 36px;/);
    assert.match(css, /@media \(max-width: 768px\) \{ \.trial-banner \{ padding: 0\.3rem 0\.75rem; text-align: left; font-size: 0\.7rem;/, 'the trial notice is smaller on a phone, and after the general rule');
    assert.ok(css.indexOf('.trial-banner { flex-shrink: 0;') < css.indexOf('@media (max-width: 768px) { .trial-banner {'));
    assert.match(css, /\.pboard \{ scroll-snap-type: x mandatory;/);
    // the sign-out and confirm-email buttons are reachable on a phone: in the drawer
    assert.match(tsx, /<div id="nav-account" class="sidebar__account"><\/div>\s*<\/aside>/);
    assert.match(tsx, /id="nav-verify-resend"/);
    assert.match(tsx, /id="nav-logout-button"/);
    assert.match(css, /\.sidebar__account \{ display: none; \}\s*@media \(max-width: 768px\) \{\s*\.user-menu \{ display: none; \}\s*\.sidebar__account \{ display: grid;/);
});
