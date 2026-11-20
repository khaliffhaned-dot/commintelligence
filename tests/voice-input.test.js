import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const V = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../voice-input.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));

test('appendSpoken joins words cleanly', () => {
    assert.equal(V.appendSpoken('', '  hello   world '), 'hello world');
    assert.equal(V.appendSpoken('Check this claim', 'about the bank'), 'Check this claim about the bank');
    assert.equal(V.appendSpoken('Check this claim  \n', 'now'), 'Check this claim now');
    assert.equal(V.appendSpoken('kept', '   '), 'kept');
});
test('voiceError says what to do, and stays quiet for silence', () => {
    assert.match(V.voiceError('not-allowed'), /microphone is blocked/i);
    assert.match(V.voiceError('network'), /internet/);
    assert.equal(V.voiceError('no-speech'), null);
    assert.equal(V.voiceError('aborted'), null);
    assert.ok(V.voiceError('something-else'));
});
test('four Malaysian languages, and the page is allowed to use the microphone', () => {
    assert.deepEqual(V.VOICE_LANGS.map((l) => l.code), ['en-MY', 'ms-MY', 'zh-CN', 'ta-IN']);
    assert.match(read('../public/_headers'), /microphone=\(self\)/);
    assert.doesNotMatch(read('../public/_headers'), /microphone=\(\)/);
});
test('voice input is wired in, only for plain text boxes (never passwords or emails), and keeps no audio', () => {
    assert.match(read('../index.tsx'), /initVoice\(/);
    const src = read('../voice-input.ts');
    assert.doesNotMatch(src, /password|type="email"|apiFetch|fetch\(/);
    assert.ok(V.VOICE_FIELDS.includes('#content-verification-input') && V.VOICE_FIELDS.includes('#cmp-brief'));
});
