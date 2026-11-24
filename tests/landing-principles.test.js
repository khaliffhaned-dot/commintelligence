import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The rules the earlier, structure-specific landing tests protected, checked against the landing page as it is now.
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const landing = html.slice(html.indexOf('<div id="landing-page"'), html.indexOf('</body>'));

test('honesty: the product tour says it is sample data, and the page says no AVEs', () => {
    assert.match(landing, /Illustration with sample data\. Headlines, outlets and numbers are examples, not real coverage\./);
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

test('the product logos are real files and the list is readable by screen readers', () => {
    assert.match(landing, /class="ticker" role="group" aria-label="[^"]+"/);
    for (const k of ['cloudflare', 'claude', 'qwen', 'deepseek', 'meta', 'google', 'github']) assert.ok(fs.existsSync(new URL(`../public/logos/${k}.svg`, import.meta.url)), k);
});

test('accessibility and motion: a skip link, the FAQ is linked, and reduced motion is respected', () => {
    assert.match(landing, /class="skip-link" href="#how"/);
    assert.match(landing, /href="#faq"/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('the trial and legal notice is still on the page', () => {
    assert.match(landing, /Trial version/i);
    assert.match(landing, /Responsible AI and Legal Notice/);
});

test('no claim of who helped design it or who reviewed it: nothing we cannot show', () => {
    assert.doesNotMatch(landing, /designed with input from|reviewed (against|by) |endorsed by|trusted by|used by (leading|major)/i);
    assert.match(landing, /structured around the AMEC Integrated Evaluation Framework/);
});
