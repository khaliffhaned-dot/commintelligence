import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = tsx.indexOf('async function handleDeepfakeDetection()');
const result = tsx.slice(start, tsx.indexOf("if (exportBtn) exportBtn.style.display = 'inline-flex';", start));

test('Verify result is evidence first: audit line, verdict strip and guardrail, then review beside provenance, then actions, and the explanation last', () => {
    const order = ['vf-meta', 'vf-verdict', 'vf-guard', 'vf-grid', 'vf-actions', 'how-to-read'].map((k) => result.indexOf(`class="${k}`) >= 0 ? result.indexOf(`class="${k}`) : result.indexOf(k));
    assert.ok(order.every((n) => n > 0), 'every part is there');
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'in that order');
    assert.match(result, /Client: \$\{escapeHtml\(clientName\)\}/);
    assert.match(result, /SHA-256 <span class="ep-hash">/);
    assert.match(result, /formatStamp\(new Date\(\)\)/, 'MYT timestamp');
    assert.match(result, /Checked in your browser/, 'the local signature check says so');
    assert.match(result, /Cannot prove authenticity/);
});

test('the explanation is open on a first check only, and the actions fill a form without sending it', () => {
    assert.match(result, /localStorage\.getItem\('verifySeen'\) !== '1'/);
    assert.match(result, /\$\{firstCheck \? ' open' : ''\}/);
    assert.match(result, /id="vf-to-claim">Log in Claim Check/);
    assert.match(result, /id="vf-to-holding">Draft holding statement in Protect/);
    assert.doesNotMatch(result.slice(result.indexOf("getElementById('vf-to-claim')")), /\.submit\(|requestSubmit|generate-plan-button/, 'nothing is submitted for the person');
});

test('the trial notice can be closed for the visit and the two-column layout collapses on narrow screens', () => {
    assert.match(tsx, /sessionStorage\.setItem\('trialBannerClosed', '1'\)/);
    assert.match(tsx, /aria-label', 'Hide this notice for this visit'/);
    assert.match(css, /\.vf-result \.vf-grid \{ display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/);
    assert.match(css, /@media \(max-width: 1100px\) \{ \.vf-result \.vf-grid \{ grid-template-columns: 1fr/);
});

test('Claim Check uses the same evidence-first layout: audit line with the claim hash, verdict and guardrail, evidence beside spread, actions, explanation last', () => {
    const a = tsx.indexOf('function renderClaimCheckView()');
    const claim = tsx.slice(a, tsx.indexOf('async function runCoverageSearch', a));
    const order = ['vf-meta', 'vf-claim', 'vf-verdict', 'vf-guard', 'vf-grid', 'vf-actions', 'how-to-read'].map((k) => claim.indexOf(k));
    assert.ok(order.every((n) => n > 0), 'every part is there');
    assert.deepEqual([...order].sort((x, y) => x - y), order, 'in that order');
    assert.match(claim, /Claim SHA-256/);
    assert.match(claim, /localStorage\.getItem\('claimSeen'\) !== '1'/);
    assert.match(claim, /id="claim-to-holding">Draft holding statement in Protect/);
    assert.match(claim, /id="claim-to-image">Check an image in Verify/);
    assert.match(claim, /Evidence \$\{verifiedBadge\(\)\}/, 'evidence is marked source-linked');
    assert.match(claim, /\$\{estimateBadge\(\)\}/, 'the assessment is marked as an AI estimate');
    assert.match(css, /\.claim-form \.claim-input \{ display: block; width: 100%/);
});
