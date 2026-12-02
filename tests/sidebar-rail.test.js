import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = read('../index.css'), app = read('../index.tsx'), nav = read('../mobile-nav.ts');
// the last block of rules for the side navigation: the one that wins
const block = css.slice(css.lastIndexOf('/* ---- Side navigation: a collapsible rail, tight rhythm'));

test('the sidebar folds to an icon rail with a chevron in its header: 16rem expanded, 4rem collapsed', () => {
    assert.match(app, /<button type="button" id="sidebar-collapse" class="sidebar__collapse" aria-label="Collapse side navigation" aria-expanded="true" aria-controls="sidebar">/);
    assert.match(block, /body:not\(\.sidebar-collapsed\) #app-container \.sidebar \{ width: 16rem; \}/);
    assert.match(block, /body\.sidebar-collapsed #app-container \.sidebar \{ width: 4rem; \}/);
    assert.match(block, /\.sidebar__collapse \{ display: none; \}/, 'not on a phone, where the menu is a drawer');
    assert.match(block, /body\.sidebar-collapsed \.sidebar__collapse svg \{ transform: rotate\(180deg\); \}/, 'the chevron turns to point the other way');
    // the chevron and the header button do the same thing, and both say what they will do
    assert.match(nav, /const chevron = root\.getElementById\('sidebar-collapse'\);/);
    assert.match(nav, /const toggleRail = \(\) => \{ const c = root\.body\.classList\.toggle\('sidebar-collapsed'\); store\(c \? 'collapsed' : 'expanded'\); paintRail\(\); \};/);
    assert.match(nav, /chevron\?\.addEventListener\('click', toggleRail\);/);
    assert.match(nav, /for \(const b of \[toggle, chevron\]\)[^]*?setAttribute\('aria-expanded', String\(!collapsed\)\)[^]*?setAttribute\('aria-label', label\)/);
});

test('the seven sections sit 4px apart in compact rows, so the menu fits without a scrollbar', () => {
    assert.match(block, /\.sidebar__nav \{ padding-top: 0\.5rem; padding-bottom: 0\.5rem; gap: 0; \}/);
    assert.match(block, /\.nav-pillar \{ margin: 0 0 0\.25rem; \}/);
    assert.match(block, /\.nav-pillar > \.nav-item \{ padding: 0\.5rem 0\.75rem; font-size: 0\.875rem; border-radius: 0\.5rem; \}/);
    assert.match(block, /\.sub-nav-item \{ padding-top: 0\.375rem; padding-bottom: 0\.375rem; font-size: 0\.8125rem;/);
});

test('one clear active hierarchy: a faint fill for the open section, an amber edge and a stronger fill for the current screen only', () => {
    assert.match(block, /\.nav-pillar > \.nav-item\.active-parent \{ background: rgba\(255, 255, 255, 0\.05\); box-shadow: none; color: #ffffff; \}/);
    assert.match(block, /\.sub-nav-item\.active \{ border-left: 2px solid #f59e0b; padding-left: calc\(0\.75rem - 2px\); background: rgba\(255, 255, 255, 0\.1\); box-shadow: none; color: #ffffff; font-weight: 500; \}/);
    assert.match(block, /\.sub-nav-item\.active::before \{ display: none; \}/, 'the older second bar is gone');
});

test('the footer is an install pill and one row: who is signed in, and a quiet sign-out icon', () => {
    assert.match(app, /class="nav-pill nav-install" data-install-app hidden/);
    assert.match(app, /<div class="nav-account__row"><div class="nav-account__who"><strong>/);
    assert.match(app, /<button id="nav-logout-button" class="nav-account__out" type="button" aria-label="Sign out" title="Sign out"><svg/, 'an icon, with its name for assistive technology');
    assert.ok(!/id="nav-logout-button" class="btn btn-outline"/.test(app), 'no large stacked buttons');
    assert.match(block, /\.nav-pill \{ align-self: flex-start;[^}]*border-radius: 9999px;/, 'a pill');
    assert.match(block, /\.nav-account__out \{ display: grid; place-items: center; flex: none; width: 2rem; height: 2rem;/);
});

test('collapsed: a square logo badge, every section a 40px square button filled (never edged) when open, and only the sign-out icon below', () => {
    assert.match(block, /sidebar-collapsed #app-container \.sidebar__header::before \{ width: 2rem; height: 2rem; flex: none; border-radius: 0\.5rem; \}/, 'the V is a square, not a tall pill');
    assert.match(block, /sidebar-collapsed #app-container \.sidebar \.nav-pillar > \.nav-item \{\s*display: flex; align-items: center; justify-content: center; width: 2\.5rem; height: 2\.5rem; margin: 0 auto; padding: 0; border: 0; border-radius: 0\.5rem; box-shadow: none;/);
    assert.match(block, /\.nav-item\.active-parent \{ background: rgba\(255, 255, 255, 0\.1\); color: #fbbf24; box-shadow: none; \}/, 'filled, with a warm icon, and no clipped side border');
    assert.match(block, /sidebar-collapsed #app-container \.sidebar__account :is\(\.nav-account__who, \.nav-pill, \.badge\) \{ display: none; \}/);
});
