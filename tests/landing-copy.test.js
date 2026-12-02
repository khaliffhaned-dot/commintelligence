import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PLANS } from '../functions/_lib/plans.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('../index.html');
const text = (s) => s.replace(/<[^>]+>/g, '');

test('the hero card and the dashboard preview agree: net sentiment +24 across 412 tagged articles, on the same scale', () => {
    assert.match(html, /<p class="hero-proof__figure">\+24 <span>from 412 tagged articles<\/span><\/p>/);
    assert.ok(!html.includes('+0.18'), 'no second scale');
    assert.match(html, /net sentiment \+24 across 412 tagged articles/, 'the preview says the same');
    assert.match(html, /Positive 46%/);
    assert.match(html, /Negative 22%/); // 46 minus 22 is +24
});

test('the plan cards state each plan\'s monthly allowances, and they are the real limits', () => {
    const cards = Object.fromEntries([...html.matchAll(/<div class="trust-card[^"]*"><h3>(Free|Pro|Business)<\/h3><p>([^]*?)<\/p><\/div>/g)].map((m) => [m[1], text(m[2])]));
    const n = (v) => v.toLocaleString('en-US');
    for (const [name, key] of [['Free', 'free'], ['Pro', 'pro']]) {
        const l = PLANS[key].limits;
        assert.ok(cards[name].includes(`Each month: ${n(l.claim_check)} claim checks, ${n(l.ai_request)} AI requests and ${n(l.audio_clip)} audio clips.`), name);
    }
    for (const k of ['claim_check', 'ai_request', 'audio_clip']) assert.equal(PLANS.business.limits[k], Infinity);
    assert.match(cards.Business, /No monthly limit on claim checks, AI requests or audio clips\./);
});

test('the footer keeps one clear line and the logo notice; the statutes live in the full notice', () => {
    const foot = text(html.slice(html.indexOf('<p class="footer-trial">'), html.indexOf('</p>', html.indexOf('<p class="footer-trial">'))));
    assert.match(foot, /AI results can be wrong and are not legal, financial or forensic advice\./);
    assert.match(foot, /Product names and logos belong to their owners; no endorsement is implied\./);
    assert.ok(!/Personal Data Protection Act/.test(foot));
    assert.match(read('../public/responsible-ai.html'), /Personal Data Protection Act/, 'and it is on the page the footer links to');
    assert.ok(foot.length < 260);
});

test('the module note is one short line, with no menu map', () => {
    const note = text(html.slice(html.indexOf('<p class="modules__note'), html.indexOf('</p>', html.indexOf('<p class="modules__note'))));
    assert.match(note, /^In the app these are grouped under seven areas: Dashboard, Monitor, Verify, Protect, Engage, Measure and Workspace\.$/);
});
