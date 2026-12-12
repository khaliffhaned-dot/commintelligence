import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The rules the earlier, structure-specific landing tests protected, checked against the landing page as it is now.
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const landing = html.slice(html.indexOf('<div id="landing-page"'), html.indexOf('</body>'));

test('honesty: no sample data on the page, and it says no AVEs', () => {
    assert.ok(!/sample data/i.test(landing), 'nothing on the page is sample data');
    assert.match(landing, /No AVEs, ever/);
});

test('no invented social proof: no testimonial quotes or named client logos', () => {
    assert.doesNotMatch(landing, /<blockquote/i);
    assert.doesNotMatch(landing, /testimonial/i);
});

test('the headline can be read in four languages, with English as the default', () => {
    assert.match(landing, /data-lang-btn="en" aria-pressed="true"/);
    for (const l of ['ms', 'zh', 'ta']) assert.match(landing, new RegExp(`data-lang-btn="${l}" aria-pressed="false"`));
    assert.match(landing, /<h1 class="hero-headline[^"]*">/);
});


test('accessibility and motion: a skip link, the FAQ is linked, and reduced motion is respected', () => {
    assert.match(landing, /class="skip-link" href="#landing-main"/);
    assert.match(landing, /<main class="landing-hero lp-hero" id="landing-main" tabindex="-1">/);
    assert.match(landing, /<section class="lp-section" id="product" aria-labelledby="product-title">/, 'the other links still go to the product section');
    assert.match(landing, /id="faq"/, 'the questions are kept in the page, hidden while beta testing');
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('the legal notice is still on the page', () => {
    assert.match(landing, /Responsible AI and Legal Notice/);
});

test('no claim of who helped design it or who reviewed it: nothing we cannot show', () => {
    assert.doesNotMatch(landing, /designed with input from|reviewed (against|by) |endorsed by|trusted by|used by (leading|major)/i);
    assert.match(landing, /structured around the AMEC Integrated Evaluation Framework/);
});
