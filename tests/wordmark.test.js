import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
test('wordmark: PRVAIL with a teal V, in the landing header (the app sidebar uses the logo image), and readable by screen readers as one word', () => {
    assert.match(read('../index.html'), /aria-label="PRVAIL">PR<span class="wm-v" aria-hidden="true">V<\/span>Ai<span aria-hidden="true">L<\/span>/);
    assert.match(read("../index.tsx"), /class="sidebar__logo" src="\/logo\.png/);
    const css = read('../index.css');
    assert.match(css, /\.sidebar__title-v, \.wm-v \{ color: var\(--brand-teal\); font-size: 1\.18em/);
    assert.ok(ratio('#0F766E', '#FFFFFF') >= 4.5, 'teal on a light surface');
    assert.ok(ratio('#2DD4BF', '#14181C') >= 7, 'teal on a dark surface');
});
