import test from 'node:test';
import assert from 'node:assert/strict';
import { textOf, jsonOf } from '../functions/_lib/vision-models.js';
import { FORENSIC_USER, REVIEW_MAX_TOKENS, REVIEW_TIMEOUT_MS, parseForensic } from '../functions/_lib/forensic.js';

test('a reasoning model that leaves content empty: the answer is read from its reasoning text', () => {
    const reply = { choices: [{ message: { role: 'assistant', content: null, reasoning: 'The user wants a forensic look. I see nothing odd.\n{"verdict":"Likely authentic","confidence":62,"findings":[],"top_evidence":[]}' } }] };
    assert.match(textOf(reply), /Likely authentic/);
    assert.equal(parseForensic(jsonOf(reply)).confidence, 62);
    assert.equal(textOf({ choices: [{ message: { content: 'plain answer', reasoning: 'ignored' } }] }), 'plain answer', 'a real answer always wins');
});
test('the review budget leaves room for thinking and for the answer', () => {
    assert.ok(REVIEW_MAX_TOKENS >= 3000);
    assert.ok(REVIEW_TIMEOUT_MS >= 55000 && REVIEW_TIMEOUT_MS < 90000);
    assert.ok(FORENSIC_USER.length < 1600);
});
