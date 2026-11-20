import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('Client Coverage tries once more after a server error before showing "Couldn\'t load coverage"', () => {
    const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.match(app, /if \(res\.status >= 500\) \{ await new Promise\(\(ok\) => setTimeout\(ok, 800\)\); res = await apiFetch\(url\); \}/);
});
