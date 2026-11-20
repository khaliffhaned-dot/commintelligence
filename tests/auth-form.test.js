import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const form = app.slice(app.indexOf("const err = document.getElementById('auth-error')!;"), app.indexOf('if (signup) resetTurnstile();\n                    }\n                });'));

test('sign-up form: every message is shown in view and announced, so the button never seems dead on a small screen', () => {
    assert.match(form, /const say = \(m: string\) => \{ err\.textContent = m; err\.setAttribute\('role', 'alert'\); err\.scrollIntoView\?\.\(\{ block: 'center' \}\); \};/);
    assert.doesNotMatch(form.replace("err.textContent = '';", '').replace('err.textContent = m;', ''), /err\.textContent = /, 'no message bypasses say()');
});
test('sign-up form: the bot check only blocks the button while it is actually on screen, so a check that cannot load never leaves it dead', () => {
    assert.match(form, /if \(signup && tsBox && !tsBox\.hidden && !tsToken\)/);
});
