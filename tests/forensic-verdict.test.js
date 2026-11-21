import test from 'node:test';
import assert from 'node:assert/strict';
import { parseForensic } from '../functions/_lib/forensic.js';

test('verdict words are read forgivingly: case, a full stop, quotes and a missing hyphen', () => {
    for (const v of ['Likely authentic', 'likely authentic.', 'LIKELY AUTHENTIC', '"Likely authentic"']) assert.equal(parseForensic({ verdict: v, confidence: 60 }).confidence, 60, v);
    assert.ok(parseForensic({ verdict: 'AI generated', confidence: 70 }), 'AI generated');
    assert.ok(parseForensic({ verdict: 'Likely AI generated.', confidence: 70 }));
    assert.equal(parseForensic({ verdict: 'Probably fine', confidence: 50 }), null, 'a verdict we do not know is still refused');
    assert.equal(parseForensic(null), null);
});
