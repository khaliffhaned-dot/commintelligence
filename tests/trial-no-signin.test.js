import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('on a trial link the form only offers Create account: no Sign in or Admin passcode switch', () => {
    assert.ok(app.includes("mode !== 'login' && !trialToken ?"), 'the Sign in switch is hidden');
    assert.ok(app.includes('!forgot && !trialToken ?'), 'and so is the Admin passcode switch');
    assert.ok(app.includes('data-mode="signup">Create an account'), 'the sign-up form itself is unchanged');
});
