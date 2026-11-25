import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, load } from './helpers.js';

const { CONSENT_VERSION } = await load('functions/_lib/consent.js');
const body = (over = {}) => ({ email: 'c' + Math.random().toString(36).slice(2, 8) + '@example.com', password: 'a-long-password-1', name: 'Cee', orgName: 'Consent Agency', ...over });
const rows = (env, email) => env.sql.prepare('SELECT c.kind, c.granted, c.version FROM consents c JOIN users u ON u.id = c.user_id WHERE u.email = ? ORDER BY c.kind').all(email.toLowerCase());

test('sign-up is refused on the server unless the terms and privacy agreement is sent', async () => {
    const env = makeEnv();
    for (const over of [{}, { acceptTerms: false }, { acceptTerms: 'true' }]) {
        const r = await api(env, 'auth/signup', 'POST', { body: body(over) });
        assert.equal(r.status, 400);
        assert.match(r.body.error, /Terms of Service and Privacy Policy/);
    }
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0, 'no account was created');
});

test('an accepted sign-up records the terms agreement and the marketing choice, with the wording version', async () => {
    const env = makeEnv();
    const b = body({ acceptTerms: true });
    assert.equal((await api(env, 'auth/signup', 'POST', { body: b })).status, 200);
    assert.deepEqual(rows(env, b.email).map((r) => [r.kind, r.granted, r.version]), [['marketing', 0, CONSENT_VERSION], ['terms_privacy', 1, CONSENT_VERSION]], 'marketing is off unless chosen');
    const c = body({ acceptTerms: true, marketing: true });
    assert.equal((await api(env, 'auth/signup', 'POST', { body: c })).status, 200);
    assert.equal(rows(env, c.email).find((r) => r.kind === 'marketing').granted, 1);
    const d = body({ acceptTerms: true, marketing: 'yes' });
    await api(env, 'auth/signup', 'POST', { body: d });
    assert.equal(rows(env, d.email).find((r) => r.kind === 'marketing').granted, 0, 'only a true value counts as consent');
});

test('the sign-up form has a required terms tick with the purpose in English and Malay, and a separate optional marketing tick', async () => {
    const fs = await import('node:fs');
    const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.match(tsx, /id="auth-consent" type="checkbox" required/);
    assert.match(tsx, /Personal Data Protection Act 2010 to run my account/);
    assert.match(tsx, /Akta Perlindungan Data Peribadi 2010/);
    assert.match(tsx, /id="auth-marketing" type="checkbox" style/);
    assert.doesNotMatch(tsx, /id="auth-marketing" type="checkbox"[^>]*(required|checked)/, 'marketing is optional and off by default');
    assert.match(tsx, /acceptTerms: true, marketing:/);
});
