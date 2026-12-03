import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const S = String.raw`html\[data-theme\] body #landing-page \.hero-headline \.ai-highlight`;
const block = (sel) => { const m = css.match(new RegExp(sel + String.raw` \{([^}]*)\}`, 'g')); return m ? m[m.length - 1] : ''; };

test('the headline word is plain bold red in the headline\'s own type: no stamp, no tilt, no animation', () => {
    const b = block(S);
    assert.match(b, /color: #b91c1c !important/);
    assert.match(b, /font: inherit/);
    assert.match(b, /text-transform: none/);
    assert.match(b, /transform: none/);
    assert.match(b, /animation: none/);
    assert.match(b, /background: none !important/, 'no gradient text');
    assert.ok(!css.includes('@keyframes stamp-in'));
});

test('it wins over the older rules that colour this word, because it carries their selector and comes last', () => {
    const all = [...css.matchAll(/\.hero-headline \.ai-highlight/g)].map((m) => m.index);
    assert.ok(css.indexOf('plain bold red') > all[all.length - 5], 'after the earlier rules');
});
