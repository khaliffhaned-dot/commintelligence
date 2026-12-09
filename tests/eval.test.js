import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { score, passes, wilson, validateCases } from '../eval/score.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval');

test('eval cases: valid, unique ids, labelled, with acceptable verdicts, covering all four languages', () => {
    const { cases } = JSON.parse(fs.readFileSync(path.join(dir, 'claims.json'), 'utf8'));
    assert.ok(cases.length >= 16);
    assert.equal(new Set(cases.map((c) => c.id)).size, cases.length, 'ids are unique');
    for (const c of cases) {
        assert.ok(['false', 'true', 'unknowable'].includes(c.label), c.id);
        assert.ok(c.claim.length >= 8, c.id);
        assert.ok(Array.isArray(c.acceptable) && c.acceptable.length, c.id);
        if (c.label === 'false') assert.ok(!c.acceptable.includes('Supported'), c.id + ': a false claim can never be acceptably Supported');
        if (c.label === 'true') assert.ok(!c.acceptable.includes('Contradicted'), c.id + ': a true claim can never be acceptably Contradicted');
    }
    assert.deepEqual([...new Set(cases.map((c) => c.lang))].sort(), ['en', 'ms', 'ta', 'zh']);
});

const cases = [
    { id: 'a', lang: 'en', label: 'false', acceptable: ['Unverified', 'Contradicted'] },
    { id: 'b', lang: 'ms', label: 'false', acceptable: ['Unverified', 'Contradicted'] },
    { id: 'c', lang: 'en', label: 'true', acceptable: ['Supported'] },
    { id: 'd', lang: 'en', label: 'unknowable', acceptable: ['Unverified'] },
];

test('scoring: a perfect run passes the gate', () => {
    const s = score(cases, [{ id: 'a', verdict: 'Contradicted' }, { id: 'b', verdict: 'Unverified' }, { id: 'c', verdict: 'Supported' }, { id: 'd', verdict: 'Unverified' }]);
    assert.equal(s.acceptablePct, 100);
    assert.equal(s.dangerousCount, 0);
    assert.equal(s.falseSupportedPct, 0);
    assert.equal(passes(s), true);
});

test('scoring: confirming a false claim is dangerous and fails the gate even if everything else is right', () => {
    const s = score(cases, [{ id: 'a', verdict: 'Supported' }, { id: 'b', verdict: 'Unverified' }, { id: 'c', verdict: 'Supported' }, { id: 'd', verdict: 'Unverified' }]);
    assert.equal(s.dangerousCount, 1);
    assert.equal(s.falseSupportedPct, 50);
    assert.equal(s.acceptablePct, 75);
    assert.equal(passes(s), false);
});

test('scoring: denying a true claim is dangerous; missing or failed answers are not hidden', () => {
    const s = score(cases, [{ id: 'a', verdict: 'Unverified' }, { id: 'b', verdict: null }, { id: 'c', verdict: 'Contradicted' }]);
    assert.equal(s.trueContradictedPct, 100);
    assert.equal(s.dangerousCount, 1);
    assert.equal(s.failedToAnswer, 2, 'a null verdict and a missing result both count as failures');
    assert.equal(passes(s), false);
});

test('scoring: with no true cases the true-claim figure is null, not a flattering zero', () => {
    const s = score(cases.filter((c) => c.label !== 'true'), [{ id: 'a', verdict: 'Unverified' }, { id: 'b', verdict: 'Unverified' }, { id: 'd', verdict: 'Unverified' }]);
    assert.equal(s.trueContradictedPct, null);
    assert.equal(s.trueCases, 0);
});

test('uncertainty: a perfect small run is not quoted as certainty', () => {
    const perfect = wilson(16, 16);
    assert.equal(perfect.high, 100);
    assert.ok(perfect.low < 100 && perfect.low > 75, '16 of 16 still leaves room for doubt');
    const zero = wilson(0, 16);
    assert.equal(zero.low, 0);
    assert.ok(zero.high > 0, '0 of 16 is not proof of a zero rate');
    assert.equal(wilson(0, 0), null);
    assert.ok(wilson(8, 16).high - wilson(8, 16).low > wilson(80, 160).high - wilson(80, 160).low, 'more cases narrow the interval');
    const s = score(cases, cases.map((c) => ({ id: c.id, verdict: c.acceptable[0] })));
    assert.deepEqual(s.acceptableCi, wilson(4, 4));
});

test('held-out split: only report cases form the publishable figure, and absent split means tune', () => {
    const mixed = [
        { id: 'a', lang: 'en', label: 'false', acceptable: ['Unverified'] },                    // tune, by default
        { id: 'r1', lang: 'en', label: 'true', split: 'report', acceptable: ['Supported'] },
        { id: 'r2', lang: 'ms', label: 'false', split: 'report', acceptable: ['Unverified'] },
    ];
    const s = score(mixed, [{ id: 'a', verdict: 'Supported' }, { id: 'r1', verdict: 'Supported' }, { id: 'r2', verdict: 'Unverified' }]);
    assert.equal(s.acceptablePct, 66.7, 'the overall figure includes the tuning case');
    assert.equal(s.reportTotal, 2);
    assert.equal(s.reportAcceptablePct, 100, 'the held-out figure ignores the tuning case');
    assert.equal(s.reportDangerousCount, 0);
    assert.equal(s.dangerousCount, 1, 'a dangerous tuning case still fails the release gate');
    assert.equal(passes(s), false);
    const none = score(cases, cases.map((c) => ({ id: c.id, verdict: c.acceptable[0] })));
    assert.equal(none.reportTotal, 0);
    assert.equal(none.reportAcceptablePct, null, 'no held-out cases means no publishable figure, not a flattering one');
});

test('case validation: the dry run catches a bad set before it spends quota', () => {
    assert.deepEqual(validateCases(JSON.parse(fs.readFileSync(path.join(dir, 'claims.json'), 'utf8')).cases), []);
    const errs = validateCases([
        { id: 'x', lang: 'en', label: 'false', claim: 'a long enough claim', acceptable: ['Supported'] },
        { id: 'x', lang: 'en', label: 'true', claim: 'a long enough claim', acceptable: ['Contradicted'] },
        { id: 'y', lang: 'en', label: 'maybe', claim: 'short', acceptable: [] },
        { id: 'z', lang: 'en', label: 'true', claim: 'a long enough claim', acceptable: ['Supported'], split: 'holdout' },
    ]);
    assert.ok(errs.some((e) => e.includes('duplicate')));
    assert.ok(errs.some((e) => e.includes('never be acceptably Supported')));
    assert.ok(errs.some((e) => e.includes('never be acceptably Contradicted')));
    assert.ok(errs.some((e) => e.includes('label must be')));
    assert.ok(errs.some((e) => e.includes('split must be')));
    assert.deepEqual(validateCases([]), ['no cases']);
});
