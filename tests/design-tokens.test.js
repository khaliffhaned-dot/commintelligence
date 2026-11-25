import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const badgesSrc = fs.readFileSync(new URL('../badges.ts', import.meta.url), 'utf8');

test('fonts are self-hosted: every declared file exists, nothing is requested from Google, and the policy needs no outside font source', () => {
    const files = [...css.matchAll(/url\('\/fonts\/([^']+\.woff2)'\)/g)].map((m) => m[1]);
    assert.ok(files.length >= 10, 'Plex Sans, Plex Mono and Noto Sans Tamil are declared');
    for (const f of files) {
        const bytes = fs.readFileSync(new URL(`../public/fonts/${f}`, import.meta.url));
        assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOF2', f + ' is a real woff2 file');
    }
    assert.doesNotMatch(css, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
    assert.match(css, /--font-sans: 'IBM Plex Sans', 'Noto Sans Tamil', 'Noto Sans SC'/);
    assert.match(css, /--font-mono: 'IBM Plex Mono'/);
    assert.match(css, /font-display: swap/);
    assert.match(html, /rel="preload" href="\/fonts\/ibm-plex-sans-latin-400-normal\.woff2" as="font"/);
});

test('the epistemic badges have tokens for both themes and a mark besides the colour', () => {
    for (const [fg, bg] of [['#15803d', '#dcfce7'], ['#b45309', '#fef3c7'], ['#475569', '#e2e8f0']]) assert.ok(css.includes(fg) && css.includes(bg), fg);
    for (const [fg, bg] of [['#4ade80', 'rgba(74, 222, 128, 0.12)'], ['#fbbf24', 'rgba(251, 191, 36, 0.14)'], ['#94a3b8', 'rgba(148, 163, 184, 0.12)']]) assert.ok(css.includes(fg) && css.includes(bg), fg);
    for (const kind of ['verified', 'estimate', 'unverified']) assert.match(css, new RegExp(`\\.ep-badge--${kind}::before \\{ content:`), kind + ' has a mark');
});

test('the badge helpers make one span per kind, with the default wording and escaped custom text', () => {
    assert.match(badgesSrc, /verified: 'Source-linked'/);
    assert.match(badgesSrc, /estimate: 'AI estimate'/);
    assert.match(badgesSrc, /unverified: 'Unverified'/);
    assert.match(badgesSrc, /class="ep-badge ep-badge--\$\{kind\}"/);
    assert.match(badgesSrc, /esc\(label \|\| EPISTEMIC_LABEL\[kind\]\)/, 'custom wording is escaped');
});

test('the app layer: flat canvas, hairline cards instead of glass, one heading scale, forms that fill their cards, and figures that wrap', () => {
    const layer = css.slice(css.indexOf('Editorial Institutional app layer'));
    assert.match(layer, /#main-content \{ background: var\(--ps-canvas\) !important/);
    assert.match(layer, /\.card:not\(\.dash-hero\) \{[^}]*border: 1px solid var\(--ps-line\)[^}]*backdrop-filter: none/);
    assert.match(layer, /\.view-header h2 \{ font-size: clamp\(/);
    assert.match(layer, /\.w-full \{ width: 100%; \}/, 'the "w-full" class the forms use is defined');
    assert.match(layer, /\.kpi__value \{ white-space: normal !important/);
    assert.match(layer, /\.form-control:not\(\[style\*="flex"\]\)/, 'forms that set their own row layout are left alone');
});
