import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const layer = css.slice(css.lastIndexOf('Landing page, final layer: one token set per theme'));

const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const token = (block, name) => (block.match(new RegExp(`--${name}: (#[0-9a-fA-F]{6})`)) || [])[1];

const light = layer.slice(layer.indexOf('#landing-page {'), layer.indexOf('html[data-theme="dark"] #landing-page {'));
const dark = layer.slice(layer.indexOf('html[data-theme="dark"] #landing-page {'), layer.indexOf('html[data-theme] #landing-page { background'));

test('landing tokens: text and secondary text are readable on the page and on cards, in both themes', () => {
    for (const [name, block] of [['light', light], ['dark', dark]]) {
        const t = token(block, 'lp-text'), t2 = token(block, 'lp-text-2');
        for (const surface of ['lp-bg', 'lp-bg-alt', 'lp-card', 'lp-card-2']) {
            const s = token(block, surface) || token(light, surface);
            assert.ok(ratio(t, s) >= 12, `${name}: text on ${surface}`);
            assert.ok(ratio(t2, s) >= 7, `${name}: secondary text on ${surface}`);
        }
    }
});

test('landing tokens: the accent reads on both backgrounds and the button text reads on the accent', () => {
    assert.ok(ratio(token(light, 'lp-accent'), token(light, 'lp-bg')) >= 4.5);
    assert.ok(ratio(token(dark, 'lp-accent'), token(dark, 'lp-bg')) >= 4.5);
    assert.ok(ratio(token(light, 'lp-accent-text'), token(light, 'lp-accent')) >= 4.5);
    assert.ok(ratio(token(dark, 'lp-accent-text'), token(dark, 'lp-accent')) >= 4.5);
});

test('the final landing layer styles cards, chips, buttons and the FAQ from the tokens, with pill buttons and a system font stack', () => {
    for (const must of ['.faq__chip', '.trust-item', '.pr, .tt, .cov', 'border-radius: 980px', 'var(--font-sans)', 'var(--lp-card)', 'var(--lp-text-2)']) assert.ok(layer.includes(must), must);
});
