import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { score, passes } from '../eval/score.mjs';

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
