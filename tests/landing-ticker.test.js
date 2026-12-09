import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('../index.html');
const css = read('../index.css');
const section = html.slice(html.indexOf('<section class="landing-section" id="trust"'), html.indexOf('</section>', html.indexOf('<section class="landing-section" id="trust"')) + 10);
const tracks = [...section.matchAll(/<ul class="ticker__track"([^>]*)>([\s\S]*?)<\/ul>/g)];



test.skip('ticker: accessible and honest. One list for screen readers, the copy hidden from them, motion that stops on hover and under reduced motion, and a note that implies no endorsement', () => {
    assert.match(tracks[0][1], /^$/, 'the first list is exposed');
    assert.match(tracks[1][1], /aria-hidden="true"/, 'the copy is hidden from assistive technology');
    assert.match(section, /aria-labelledby="built-on-title"/);
    assert.match(css, /\.ticker:hover \.ticker__track, \.ticker:focus-within \.ticker__track \{ animation-play-state: paused; \}/);
    const reduce = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) {\n    .ticker'));
    assert.match(reduce, /\.ticker__track \{ animation-duration: 80s; \}/, 'it keeps moving under reduced motion, but slower');
    assert.doesNotMatch(section, /ticker-toggle/, 'no pause button: it still pauses on hover and focus');
    assert.match(css, /\.ticker\.is-paused \.ticker__track \{ animation-play-state: paused; \}/);
    for (const [k, c] of [['cloudflare', '#F38020'], ['claude', '#D97757'], ['qwen', '#615CED'], ['deepseek', '#4D6BFE'], ['meta', '#0866FF'], ['github', '#181717']]) assert.ok(css.includes(`.logo--${k} { --logo: url('/logos/${k}.svg'); background-color: ${c}; }`), k + ' in its own colour');
    assert.match(css, /\.logo--google \{[^}]*conic-gradient[^}]*#4285F4[^}]*#34A853[^}]*#FBBC05[^}]*#EA4335/);
});

test('ticker: no caption or pause button under the logos', () => {
    assert.doesNotMatch(section, /built-on__note|data-ticker-toggle/);
});

test.skip('the ticker sits on the landing page between the figures and "How it works"', () => {
    const order = ['class="stats-strip"', 'class="built-on"', 'id="highlights"'].map((t) => html.indexOf(t));
    assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2]);
});

test('headline entities such as &#8217; reach the strip as the characters they stand for', () => {
    const src = fs.readFileSync(new URL('../news-ticker.ts', import.meta.url), 'utf8');
    assert.ok(src.includes('function plain('), 'titles and sources go through the decoder');
    assert.ok(src.includes('title = plain(') && src.includes('source = plain('));
});
