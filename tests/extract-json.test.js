import test from 'node:test';
import assert from 'node:assert/strict';
import { extractJson } from '../functions/_lib/intel.js';

test('extractJson: plain, fenced, with a reasoning block, and with braces in a preamble', () => {
    assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
    assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(extractJson('<think>maybe {"x": 0} first</think>{"verdict":"Inconclusive"}'), { verdict: 'Inconclusive' });
    assert.deepEqual(extractJson('Let me think about {hands} and {faces}. Here is the answer: {"verdict":"Likely authentic","findings":[{"observation":"a } in text"}]}'), { verdict: 'Likely authentic', findings: [{ observation: 'a } in text' }] });
    assert.throws(() => extractJson('no object here'));
});
