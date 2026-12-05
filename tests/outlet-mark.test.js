import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
// esbuild bundles the module's own imports (./escape) into the emitted code, so it stays loadable as a data: URL.
const M = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../outlet-mark.ts'), { loader: 'ts', format: 'esm', bundle: true }).code).toString('base64'));

test('an outlet is its logo, with its name still in the markup as the fallback and for screen readers', () => {
    const h = M.outletMark('New Straits Times');
    assert.match(h, /<img class="outlet__logo" src="\/api\/public\/outlet-icon\?name=New%20Straits%20Times" alt=""/);
    assert.match(h, /<span class="outlet__name">New Straits Times<\/span>/);
    assert.match(h, /title="New Straits Times"/);
    assert.equal(M.outletMark(''), '');
    assert.equal(M.outletMark(null), '');
});

test('a name is escaped everywhere it appears, so an outlet called something odd cannot add markup', () => {
    const h = M.outletMark('<img src=x onerror=alert(1)> & "Co"');
    assert.ok(!h.includes('<img src=x'), 'no raw tag');
    assert.match(h, /&lt;img src=x onerror=alert\(1\)&gt; &amp; &quot;Co&quot;/);
    assert.match(h, /name=%3Cimg/, 'and encoded in the address');
});

test('the logos start once, and every screen that names an outlet uses them', () => {
    const app = read('../index.tsx'), css = read('../index.css');
    assert.match(app, /initOutletMarks\(\);/);
    assert.ok((app.match(/outletMark\(/g) || []).length >= 9, 'the dashboard, the feed, coverage and the top lists');
    assert.match(read('../outlet-mark.ts'), /addEventListener\('load'[^]*?\}, true\);[^]*?addEventListener\('error'[^]*?\}, true\);/, 'caught on the way down, because load and error do not bubble');
    assert.match(css, /\.outlet\.has-logo \.outlet__name \{ position: absolute;/, 'the name is hidden only visually while the logo shows');
});

test('the redesigned side navigation and the glitter hero are in the stylesheet, with motion that can be stopped', () => {
    const css = read('../index.css');
    assert.match(css, /Side navigation: black, and no icons[^]*?\.sidebar \{ background: #000000;/, 'pure black');
    assert.match(css, /\.sidebar \.nav-item__content > svg \{ display: none; \}/, 'no section icons');
    assert.match(css, /body\.sidebar-collapsed #app-container \.sidebar \.nav-item__content > svg \{ display: block; \}/, 'collapsed, the rail is icons');
    assert.ok(!/nav-item::before \{\s*content: attr\(aria-label\)/.test(css), 'no first letters');
    assert.match(css, /Side navigation: left aligned, and no fills[^]*?\.nav-pillar > \.nav-item\.active-parent \{ background: none; box-shadow: inset 2px 0 0 #ffffff; \}/, 'the open section is marked by a white edge, with no fill');
    assert.match(css, /\.sidebar \.sub-nav-item\.active \{ background: none; box-shadow: none; color: #ffffff; font-weight: 700; \}/, 'the current screen by weight');
    assert.match(css, /\.sub-nav-list \{ margin-left: 0; padding-left: 0; border-left: 0; \}/, 'no indent and no guide line');
    assert.match(css, /\.sidebar \.sub-nav-item\.active::before \{ background: #ffffff; width: 2px; \}/, 'and no amber bar');
    assert.ok(!/fdf1f6|f472b6|f9a8d4|fbcfe8/i.test(css), 'no pink anywhere in the hero');
    assert.match(css, /\.hero-light::after \{\s*content: ''; position: absolute; inset: 0; z-index: 0; pointer-events: none;/, 'the glitter layer is kept');
    assert.match(css, /Landing hero: glitter/);
    assert.match(css, /@keyframes hero-glint/);
    assert.match(css, /prefers-reduced-motion: reduce\) \{ html\[data-theme\] body #landing-page \.hero-light::after \{ animation: none;/, 'the glitter holds still when motion is reduced');
});
