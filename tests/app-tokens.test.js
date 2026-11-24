import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const layer = css.slice(css.lastIndexOf('App, final layer: the same Apple-style tokens'));

const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const block = (sel) => { const i = layer.indexOf(sel); return layer.slice(i, layer.indexOf('\n}\n', i)); };
const tok = (b, n) => (b.match(new RegExp(`--${n}: (#[0-9a-fA-F]{6})`)) || [])[1];

const light = block('html[data-theme="light"] body {'), dark = block('html[data-theme="dark"] body {');

test('app tokens: text, secondary text and the accent button read on every surface, in both themes', () => {
    for (const [name, b] of [['light', light], ['dark', dark]]) {
        for (const s of ['background', 'surface', 'surface-light']) {
            assert.ok(ratio(tok(b, 'text-primary'), tok(b, s)) >= 12, `${name}: text on ${s}`);
            assert.ok(ratio(tok(b, 'text-secondary'), tok(b, s)) >= 7, `${name}: secondary text on ${s}`);
        }
        assert.ok(ratio(tok(b, 'app-accent-text'), tok(b, 'app-accent')) >= 4.5, `${name}: button text on the accent`);
        for (const c of ['app-ok', 'app-bad']) assert.ok(ratio(tok(b, c), tok(b, 'surface')) >= 4.5, `${name}: ${c} text on a card`);
    }
});

test('app layer: primary buttons take the accent explicitly (the design-system default was a neutral grey), and the banner has readable text in both themes', () => {
    assert.ok(layer.includes('html[data-theme] #app-container .btn-primary { background: var(--app-accent); border-color: var(--app-accent); color: var(--app-accent-text); }'));
    assert.match(layer, /html\[data-theme="light"\] \.trial-banner \{ background: #fff4d6; color: #4a3600;/);
    assert.match(layer, /html\[data-theme="dark"\] \.trial-banner \{ background: #2e2506; color: #ffe08a;/);
    assert.ok(ratio('#4a3600', '#fff4d6') >= 7 && ratio('#ffe08a', '#2e2506') >= 7);
});

test('no hard-coded slate text colour is left inline in the app markup', () => {
    assert.doesNotMatch(app, /style="[^"]*color:#(475569|64748b)/);
});
