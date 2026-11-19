import test from 'node:test';
import assert from 'node:assert/strict';
import { betaMean, betaVariance, betaCredibleInterval, updateBeta, fuseSentiment, fuseRisk } from '../functions/_lib/fusion.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('betaMean: α/(α+β), and an empty Beta is maximally uncertain (0.5)', () => {
    close(betaMean(2, 2), 0.5);
    close(betaMean(3, 1), 0.75);
    close(betaMean(0, 0), 0.5); // no information
});

test('betaVariance: known value, and the t<=1 fallback is the max 0.25', () => {
    close(betaVariance(1, 1), (1 * 1) / (4 * 3)); // 0.08333…
    assert.equal(betaVariance(0.5, 0.3), 0.25, 'too little mass: fall back to max variance');
    assert.ok(betaVariance(50, 50) < betaVariance(5, 5), 'more evidence tightens the distribution');
});

test('betaCredibleInterval: clamped to [0,1] and centred on the mean', () => {
    const ci = betaCredibleInterval(5, 5);
    close(ci.mean, 0.5);
    assert.ok(ci.lower >= 0 && ci.upper <= 1);
    assert.ok(ci.lower < ci.mean && ci.mean < ci.upper);
});

test('updateBeta: evidence is added conjugately and scaled by weight', () => {
    assert.deepEqual(updateBeta({ alpha: 1, beta: 1 }, { positive: 3, negative: 2 }), { alpha: 4, beta: 3 });
    assert.deepEqual(updateBeta({ alpha: 1, beta: 1 }, { positive: 2, negative: 0, weight: 1.5 }), { alpha: 4, beta: 1 });
    assert.deepEqual(updateBeta({ alpha: 2, beta: 2 }, { positive: 5, negative: 5, weight: 0 }), { alpha: 2, beta: 2 }, 'zero weight is a no-op');
});

test('fuseSentiment: order of sources does not change the posterior (conjugate updates commute)', () => {
    const a = fuseSentiment([{ channel: 'x', positive: 3, negative: 1 }, { channel: 'y', positive: 2, negative: 4 }]);
    const b = fuseSentiment([{ channel: 'y', positive: 2, negative: 4 }, { channel: 'x', positive: 3, negative: 1 }]);
    close(a.alpha, b.alpha, 1e-6);
    close(a.beta, b.beta, 1e-6);
    close(a.mean, b.mean, 1e-6);
});

test('fuseSentiment: positive evidence lifts the mean above 0.5 and net sentiment is positive', () => {
    const out = fuseSentiment([{ channel: 'news', positive: 20, negative: 2 }]);
    assert.ok(out.mean > 0.5, 'mostly positive');
    assert.ok(out.netSentiment > 0 && out.netSentiment <= 100);
    assert.equal(out.sampleSize, 22);
    assert.equal(out.breakdown.length, 1);
    assert.ok(out.lower <= out.mean && out.mean <= out.upper);
});

test('fuseSentiment: negative evidence pushes the mean below 0.5 and net sentiment negative', () => {
    const out = fuseSentiment([{ channel: 'news', positive: 1, negative: 15 }]);
    assert.ok(out.mean < 0.5);
    assert.ok(out.netSentiment < 0 && out.netSentiment >= -100);
});

test('fuseSentiment: no polarity evidence (all neutral) stays balanced at 0 net, 0 sample', () => {
    const out = fuseSentiment([{ channel: 'news', positive: 0, negative: 0 }]);
    close(out.mean, 0.5);
    assert.equal(out.netSentiment, 0);
    assert.equal(out.sampleSize, 0);
});

test('fuseSentiment: a higher weight makes the same evidence move the posterior further', () => {
    const light = fuseSentiment([{ channel: 'a', positive: 5, negative: 0, weight: 0.5 }]);
    const heavy = fuseSentiment([{ channel: 'a', positive: 5, negative: 0, weight: 2 }]);
    assert.ok(heavy.mean > light.mean, 'weight amplifies the evidence');
    assert.ok(heavy.confidence >= light.confidence, 'and tightens the estimate');
});

test('fuseSentiment: more evidence raises confidence toward 1', () => {
    const few = fuseSentiment([{ channel: 'a', positive: 3, negative: 2 }]);
    const many = fuseSentiment([{ channel: 'a', positive: 300, negative: 200 }]);
    assert.ok(many.confidence > few.confidence);
    assert.ok(many.confidence <= 1 && few.confidence >= 0);
});

test('fuseRisk: the sceptical Beta(1,4) prior keeps risk low when there is no evidence', () => {
    const out = fuseRisk([{ channel: 'news', positive: 0, negative: 0 }]);
    close(out.mean, 0.2); // 1 / (1 + 4)
    assert.ok(out.mean < 0.5, 'absent evidence, assume low risk');
});

test('fuseRisk: enough flagged items can still overcome the sceptical prior', () => {
    const out = fuseRisk([{ channel: 'news', positive: 30, negative: 2 }]);
    assert.ok(out.mean > 0.5, 'strong evidence of harm wins over the prior');
});
