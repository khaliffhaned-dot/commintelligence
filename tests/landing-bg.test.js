import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const B = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../landing-bg.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('particle count scales with the screen but stays between 28 and 90', () => {
    assert.equal(B.particleCount(320, 600), 28);
    assert.equal(B.particleCount(1440, 900), 76);
    assert.equal(B.particleCount(3840, 2160), 90);
});
test('particles start inside the screen, drift slowly, and wrap round the edges', () => {
    const ps = B.makeParticles(50, 800, 600, seq(0.2, 0.5, 0.9, 0.1, 0.7, 0.3));
    assert.equal(ps.length, 50);
    for (const p of ps) { assert.ok(p.x >= 0 && p.x <= 800 && p.y >= 0 && p.y <= 600); assert.ok(Math.abs(p.vx) <= 11 && Math.abs(p.vy) <= 11, 'a slow drift'); assert.ok(p.hue === 'teal' || p.hue === 'red'); }
    const p = [{ x: 799, y: 5, vx: 20, vy: -20, r: 1, hue: 'teal' }];
    B.advance(p, 1, 800, 600); // a long gap is capped to 50 ms
    assert.ok(p[0].x > 799 && p[0].x < 802);
    p[0].x = 811; B.advance(p, 0.01, 800, 600);
    assert.ok(p[0].x < 0, 'out of the right edge comes back on the left');
});
test('links join near particles only, stronger when closer', () => {
    const ps = [{ x: 0, y: 0 }, { x: 30, y: 40 }, { x: 500, y: 500 }];
    const ls = B.links(ps, 100);
    assert.equal(ls.length, 1);
    assert.deepEqual([ls[0].a, ls[0].b], [0, 1]);
    assert.ok(Math.abs(ls[0].k - 0.5) < 1e-9);
});
test.skip('the landing page is all dark over the canvas, and the canvas is decorative, paused when hidden and still under reduced motion', () => {
    const html = read('../index.html'), css = read('../index.css'), src = read('../landing-bg.ts'), app = read('../index.tsx');
    assert.match(html, /<div id="landing-page">\s*<canvas id="landing-bg" class="landing-bg" aria-hidden="true"><\/canvas>/);
    assert.match(css, /#landing-page \{\s*--background: #070b10;/);
    assert.match(css, /\.landing-bg \{ position: fixed;[^}]*pointer-events: none/);
    assert.match(app, /initLandingBackground\(bg, lp\)/);
    assert.match(src, /prefers-reduced-motion: reduce/);
    assert.match(src, /document\.hidden/); assert.match(src, /IntersectionObserver/);
    assert.match(src, /Math\.min\(dt, 0\.05\)/, 'a long pause cannot throw everything across the screen');
    assert.match(src, /if \(reduced \|\| running/, 'under reduced motion nothing is animated, one still picture is drawn');
    assert.match(css, /\.glass|#landing-page \.trust-card[^{]*\{[^}]*backdrop-filter: blur\(/, 'cards are frosted glass');
    assert.match(css, /@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\)/, 'with an opaque fallback where blur is not supported');
    assert.match(css, /@media \(prefers-reduced-transparency: reduce\)/, 'and no blur for people who ask for less transparency');
    const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    assert.ok(ratio('#e8eef3', '#070b10') >= 15, 'main text');
    assert.ok(ratio('#a9b6c2', '#070b10') >= 7, 'secondary text');
});
