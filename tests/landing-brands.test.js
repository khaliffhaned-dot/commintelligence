import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('../index.html'), css = read('../index.css'), readme = read('../public/logos/README.txt');
const cov = html.slice(html.indexOf('<div class="cov"'), html.indexOf('</section>', html.indexOf('<div class="cov"')));
const NAMES = ['facebook', 'whatsapp', 'x', 'tiktok', 'youtube', 'reddit', 'instagram', 'googlenews'];

test('every platform named in "What coverage includes" has its real logo, and the files are plain SVGs', () => {
    for (const n of NAMES) {
        const svg = read('../public/logos/' + n + '.svg');
        assert.match(svg, /^<svg role="img" viewBox="0 0 24 24" xmlns="http:\/\/www\.w3\.org\/2000\/svg">/, n);
        assert.ok(!/<script|onload|href=|<image|<foreignObject/i.test(svg), n + ': nothing that can run or load');
        assert.ok(svg.length < 2500, n + ': small');
        assert.match(css, new RegExp('\\.brand--' + n + ' \\{ --logo: url\\(\'/logos/' + n + '\\.svg\'\\);'), n + ' is wired up');
        assert.match(cov, new RegExp('brand--' + n + '"'), n + ' is on the page');
    }
});

test('the logos are decoration: hidden from assistive technology, with every name still in the text', () => {
    assert.ok(!/<span class="brand [^"]*"(?![^>]*aria-hidden="true")/.test(cov), 'every logo is aria-hidden');
    const text = cov.replace(/<[^>]+>/g, '');
    assert.match(text, /Social buzz: X, TikTok, YouTube, Reddit, Instagram†/, 'the sentence reads the same');
    assert.match(text, /YouTube comments and Reddit\*/);
    for (const w of ['Google News Malaysia', 'Facebook', 'WhatsApp']) assert.ok(text.includes(w), w);
});

test('the logos are credited, as the other logos are', () => {
    for (const n of NAMES) assert.ok(readme.includes(n), n + ' is in the provenance note');
    assert.match(readme, /Simple Icons[^]*CC0/);
    assert.match(readme, /trademarks of their owners, no endorsement implied, removed on request/);
});
