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

test('the footer names the three laws as tiles, says plainly what that is not, and keeps the AI notice to one line', () => {
    const laws = html.slice(html.indexOf('<section class="footer-laws"'), html.indexOf('</section>', html.indexOf('<section class="footer-laws"')));
    assert.deepEqual([...laws.matchAll(/<li><strong>([^<]+)<\/strong><span>([^<]+)<\/span><\/li>/g)].map((m) => m.slice(1)), [
        ['PDPA 2010', 'Personal Data Protection Act 2010'], ['CMA 1998', 'Communications and Multimedia Act 1998'], ['CSA 2024', 'Cyber Security Act 2024'],
    ]);
    assert.match(text(laws), /Not a certification or a statement of compliance, and not legal advice\./, 'in the same words, so it never reads as a claim of compliance');
    assert.match(laws, /aria-labelledby="footer-laws-title"/);
    const foot = text(html.slice(html.indexOf('<p class="footer-trial">'), html.indexOf('</p>', html.indexOf('<p class="footer-trial">'))));
    assert.match(foot, /AI results can be wrong and are not legal, financial or forensic advice\./);
    assert.match(foot, /Product names and logos belong to their owners; no endorsement is implied\./);
    assert.ok(!/Personal Data Protection Act/.test(foot), 'the AI notice itself stays one short line');
    assert.ok(foot.length < 260);
    assert.match(read('../public/responsible-ai.html'), /Personal Data Protection Act/, 'and the full notice covers each law');
});

test('the module note is one short line, with no menu map', () => {
    const note = text(html.slice(html.indexOf('<p class="modules__note'), html.indexOf('</p>', html.indexOf('<p class="modules__note'))));
    assert.match(note, /^In the app these are grouped under seven areas: Dashboard, Monitor, Verify, Protect, Engage, Measure and Workspace\.$/);
});

test('the enterprise section names only controls that exist, says what is not held, and invents no customers', () => {
    const s = html.slice(html.indexOf('<section class="enterprise"'), html.indexOf('</section>', html.indexOf('<section class="enterprise"')));
    const t = text(s);
    assert.match(t, /tests check that one organisation cannot read, edit or delete another's/);
    assert.match(t, /Owners can export the organisation's data and delete it/);
    assert.match(t, /Not yet: formal certifications such as SOC 2 are on the roadmap, not held today\./);
    assert.match(t, /do not list customers we do not have/);
    assert.ok(!/(SOC 2|ISO 27001) (certified|compliant)|trusted by|our customers include/i.test(t), 'no certification or customer claim');
    assert.match(s, /mailto:hello@peranti\.app/);
});

test('the modules selector is built from the existing cards, as buttons with selected state and arrow keys, never from copied words', () => {
    const src = read('../modules-selector.ts');
    assert.match(src, /role', 'tablist'/);
    assert.match(src, /aria-selected/);
    assert.match(src, /ArrowDown/);
    assert.match(src, /cloneNode\(true\)/, 'the panel is the card itself');
    assert.ok(!/innerHTML/.test(src), 'nothing is written as markup');
    assert.match(read('../index.tsx'), /initModulesSelector\(/);
});
