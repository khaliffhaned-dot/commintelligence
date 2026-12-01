import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const code = transformSync(fs.readFileSync(new URL('../dashboard-changes.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'esm' }).code;
const { completeDays, volumeAndTone, risingTopics } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

const TODAY = '2026-12-01';
/** Six whole days before today, then today itself (which is still being collected). */
const trend = (ns, poss = [], negs = []) => ns.map((n, i) => ({ day: `2026-11-${String(25 + i).padStart(2, '0')}`, n, pos: poss[i] || 0, neg: negs[i] || 0 }))
    .concat([{ day: TODAY, n: 5, pos: 0, neg: 5 }]);

test('today is left out: it is still being collected, so it never counts as a fall', () => {
    const days = completeDays(trend([30, 30, 30, 30, 30, 30]), TODAY);
    assert.equal(days.length, 6);
    assert.ok(!days.some((d) => d.day === TODAY));
    assert.deepEqual(days.map((d) => d.day), [...days].sort((a, b) => (a.day < b.day ? -1 : 1)).map((d) => d.day), 'oldest first');
    // the heavy negative day today must not reach the comparison
    assert.deepEqual(volumeAndTone(trend([30, 30, 30, 30, 30, 30]), TODAY), []);
});

test('volume: a real change is reported with both counts and the window it covers', () => {
    const [v] = volumeAndTone(trend([10, 10, 10, 30, 30, 30]), TODAY);
    assert.match(v.text, /Coverage is up 200%: 90 articles, against 30\./);
    assert.match(v.detail, /the last 3 days against the 3 before/);
    assert.match(v.detail, /Today is left out/);
    assert.equal(v.tone, 'up');
    assert.deepEqual(v.evidence, { kind: 'coverage' });
    const [down] = volumeAndTone(trend([30, 30, 30, 10, 10, 10]), TODAY);
    assert.match(down.text, /Coverage is down 67%: 30 articles, against 90\./);
    assert.equal(down.tone, 'down');
});

test('volume: nothing is claimed from small numbers, a small change, or half a comparison', () => {
    assert.deepEqual(volumeAndTone(trend([2, 2, 2, 6, 6, 6]), TODAY), [], 'too few articles for a percentage to mean anything');
    assert.deepEqual(volumeAndTone(trend([30, 30, 30, 32, 32, 32]), TODAY), [], 'a 7% drift is not a change');
    assert.deepEqual(volumeAndTone(trend([30, 30, 30]), TODAY), [], 'no earlier window to compare with');
});

test('sentiment: the move is in points, with the articles behind it and the AI caveat', () => {
    const lines = volumeAndTone(trend([40, 40, 40, 40, 40, 40], [20, 20, 20, 2, 2, 2], [2, 2, 2, 20, 20, 20]), TODAY);
    const s = lines.find((l) => /Net sentiment/.test(l.text));
    assert.match(s.text, /Net sentiment moved down 90 points, from \+45 to -45\./);
    assert.match(s.detail, /Across 120 articles/);
    assert.match(s.detail, /AI estimates/);
    assert.equal(s.tone, 'down');
    assert.ok(!volumeAndTone(trend([40, 40, 40, 40, 40, 40], [10, 10, 10, 11, 11, 11], [5, 5, 5, 5, 5, 5]), TODAY).some((l) => /Net sentiment/.test(l.text)), 'a 2-point drift is not a move');
});

test('topics: a new topic and an accelerating one, each with the day before for comparison', () => {
    const now = [{ term: 'Floods', n: 12 }, { term: 'Budget', n: 6 }, { term: 'Steady', n: 10 }];
    const two = [{ term: 'Floods', n: 12 }, { term: 'Budget', n: 8 }, { term: 'Steady', n: 30 }]; // 48h totals
    const out = risingTopics(now, two, false);
    assert.equal(out.length, 2);
    assert.match(out[0].text, /“Floods” is new today: 12 headlines, none the day before\./);
    assert.match(out[1].text, /“Budget” is rising: 6 headlines today, against 2 the day before\./);
    assert.deepEqual(out[0].evidence, { kind: 'term', term: 'Floods' });
    assert.ok(!out.some((l) => /Steady/.test(l.text)), 'a topic that is quieter than yesterday is not rising');
});

test('topics: nothing is claimed when the counting hit its limit, or when the numbers are tiny', () => {
    assert.deepEqual(risingTopics([{ term: 'Floods', n: 12 }], [{ term: 'Floods', n: 12 }], true), [], 'a truncated window makes yesterday look smaller than it was');
    assert.deepEqual(risingTopics([{ term: 'Floods', n: 3 }], [{ term: 'Floods', n: 3 }], false), [], 'three headlines is not a trend');
});

test('every line carries its own denominator and what to open to check it', () => {
    const lines = [...volumeAndTone(trend([10, 10, 10, 40, 40, 40], [0, 0, 0, 20, 20, 20], [5, 5, 5, 0, 0, 0]), TODAY),
        ...risingTopics([{ term: 'Floods', n: 12 }], [{ term: 'Floods', n: 12 }], false)];
    assert.ok(lines.length >= 3);
    for (const l of lines) {
        assert.ok(/\d/.test(l.text), `a number in: ${l.text}`);
        assert.ok(l.detail.length > 20, `says how it was counted: ${l.text}`);
        assert.ok(l.evidence.kind === 'coverage' || l.evidence.term, `opens its evidence: ${l.text}`);
        assert.ok(['up', 'down', 'flat'].includes(l.tone));
    }
});
