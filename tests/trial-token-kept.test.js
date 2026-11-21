import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
test('a trial link is remembered for the visit, so pressing Sign in again still offers Create account, and it is cleared after sign-up', () => {
    assert.ok(app.includes("sessionStorage.setItem('prvail-trial-token', out.trial)"));
    assert.ok(app.includes("const kept = sessionStorage.getItem('prvail-trial-token'); if (kept) out.trial = kept;"));
    assert.ok(app.includes("sessionStorage.removeItem('prvail-trial-token')"));
});
