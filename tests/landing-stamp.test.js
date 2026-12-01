import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const S = 'html\\[data-theme\\] body #landing-page \\.hero-headline \\.ai-highlight';
const block = (sel) => { const m = css.match(new RegExp(sel + ' \\{([^}]*)\\}', 'g')); return m ? m.sort((x, y) => y.length - x.length)[0] : ''; }; // the main rule is the longest; the reduced-motion one is short

test('the headline word is a rubber stamp: upper-case, heavy, red, in a double rule, tilted', () => {
    const b = block(S);
    assert.match(b, /text-transform: uppercase/);
    assert.match(b, /font-weight: 800 !important/);
    assert.match(b, /color: #b91c1c !important/);
    assert.match(b, /border: 0\.075em solid #b91c1c/);
    assert.match(b, /box-shadow: 0 0 0 0\.05em #eceef0, 0 0 0 0\.1em rgba\(185, 28, 28, 0\.6\)/, 'the second rule');
    assert.match(b, /transform: rotate\(-5deg\)/);
    assert.match(b, /background: none !important/, 'no gradient text any more');
});

test('it wins over the older rules that colour this word, because it carries their selector and comes last', () => {
    const all = [...css.matchAll(/\.hero-headline \.ai-highlight/g)].map((m) => m.index);
    assert.ok(css.lastIndexOf('stamp-in') > all[all.length - 5], 'after the earlier rules');
    assert.ok(css.indexOf('@keyframes stamp-in') > css.indexOf('hero-headline .ai-highlight { color: transparent'), 'and after the last of them');
});

test('it lands once and then stays; for reduced motion it is simply there', () => {
    assert.match(css, /animation: stamp-in 0\.5s [^;]*both;/);
    assert.match(css, /@keyframes stamp-in \{[^}]*scale\(1\.7\)[^]*?100% \{ transform: rotate\(-5deg\) scale\(1\); opacity: 0\.93; \}/);
    assert.match(css, /prefers-reduced-motion: reduce\) \{ html\[data-theme\] body #landing-page \.hero-headline \.ai-highlight \{ animation: none; \} \}/);
});

test('worn spots are decoration only: they take no clicks and sit inside the stamp', () => {
    const w = css.match(new RegExp(S + '::after \\{([^}]*)\\}'));
    assert.ok(w, 'the worn-ink layer exists');
    assert.match(w[1], /pointer-events: none/);
    assert.match(w[1], /radial-gradient\(circle at 12% 30%/);
});
