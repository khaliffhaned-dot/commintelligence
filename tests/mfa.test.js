import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { base32Encode, base32Decode, totpCode, verifyTotp, encryptSecret, decryptSecret, stepFor } from '../functions/_lib/totp.js';

const KEY = 'k'.repeat(40);
const mkEnv = () => makeEnv({ extra: { MFA_ENCRYPTION_KEY: KEY } });

test('totp: matches the RFC 6238 test vector and base32 round-trips', async () => {
    const secret = base32Encode(new TextEncoder().encode('12345678901234567890'));
    assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    assert.deepEqual([...base32Decode(secret)], [...new TextEncoder().encode('12345678901234567890')]);
    assert.equal(await totpCode(secret, 59 * 1000), '287082', 'RFC 6238 Appendix B, T = 59 s (last six digits of 94287082)');
    assert.equal(await totpCode(secret, 1111111109 * 1000), '081804');
    assert.equal(await totpCode(secret, 2000000000 * 1000), '279037');
});

test('totp: one step of drift is allowed, more is not, and a used step cannot be replayed', async () => {
    const secret = base32Encode(new TextEncoder().encode('12345678901234567890'));
    const now = 1111111109 * 1000;
    const code = await totpCode(secret, now);
    assert.equal(await verifyTotp(secret, code, { nowMs: now }), stepFor(now));
    assert.equal(await verifyTotp(secret, code, { nowMs: now + 30000 }), stepFor(now), 'one step late is fine');
    assert.equal(await verifyTotp(secret, code, { nowMs: now + 90000 }), null, 'three steps late is refused');
    assert.equal(await verifyTotp(secret, code, { nowMs: now, lastStep: stepFor(now) }), null, 'replay refused');
    assert.equal(await verifyTotp(secret, '12345', { nowMs: now }), null);
    assert.equal(await verifyTotp(secret, 'abcdef', { nowMs: now }), null);
});

test('totp: the stored secret is encrypted and a different key cannot read it', async () => {
    const env = mkEnv();
    const stored = await encryptSecret(env, 'JBSWY3DPEHPK3PXP');
    assert.ok(!stored.includes('JBSWY3DPEHPK3PXP'));
    assert.equal(await decryptSecret(env, stored), 'JBSWY3DPEHPK3PXP');
    await assert.rejects(() => decryptSecret({ MFA_ENCRYPTION_KEY: 'z'.repeat(40) }, stored));
});

async function enrol(env, user) {
    const begin = await api(env, 'mfa', 'POST', { cookie: user.cookie, body: { action: 'begin', password: user.password } });
    assert.equal(begin.status, 200);
    const confirm = await api(env, 'mfa', 'POST', { cookie: user.cookie, body: { action: 'confirm', code: await totpCode(begin.body.secret) } });
    assert.equal(confirm.status, 200);
    // Confirming used this 30-second step; sign-in needs a later one. Step the clock record back so the same app code works, as it would after a short wait.
    env.sql.prepare('UPDATE users SET totp_last_step = totp_last_step - 5 WHERE email = ?').run(user.email);
    return { secret: begin.body.secret, recoveryCodes: confirm.body.recoveryCodes };
}

test('mfa setup: needs the password, proves the app works, shows recovery codes once, and never stores the secret in plain text', async () => {
    const env = mkEnv();
    const u = await signUp(env, { orgName: 'Secure Agency' });
    assert.equal((await api(env, 'mfa', 'GET', {})).status, 401);
    assert.deepEqual((await api(env, 'mfa', 'GET', { cookie: u.cookie })).body, { available: true, enabled: false, recoveryCodesLeft: 0 });
    assert.equal((await api(env, 'mfa', 'POST', { cookie: u.cookie, body: { action: 'begin', password: 'wrong-password-123' } })).status, 401);
    assert.equal((await api(env, 'mfa', 'POST', { cookie: u.cookie, body: { action: 'confirm', code: '123456' } })).status, 400, 'cannot confirm before starting');

    const begin = await api(env, 'mfa', 'POST', { cookie: u.cookie, body: { action: 'begin', password: u.password } });
    assert.match(begin.body.otpauth, /^otpauth:\/\/totp\/PRVAiL:/);
    const row = env.sql.prepare('SELECT totp_secret_enc, totp_enabled_at FROM users WHERE email = ?').get(u.email);
    assert.ok(row.totp_secret_enc && !row.totp_secret_enc.includes(begin.body.secret), 'stored encrypted');
    assert.equal(row.totp_enabled_at, null, 'not on until the code is proven');

    assert.equal((await api(env, 'mfa', 'POST', { cookie: u.cookie, body: { action: 'confirm', code: '000000' } })).status, 400);
    const ok = await api(env, 'mfa', 'POST', { cookie: u.cookie, body: { action: 'confirm', code: await totpCode(begin.body.secret) } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.recoveryCodes.length, 8);
    assert.equal(new Set(ok.body.recoveryCodes).size, 8);
    assert.ok(!JSON.stringify(env.sql.prepare('SELECT * FROM mfa_recovery').all()).includes(ok.body.recoveryCodes[0]), 'recovery codes are stored hashed');
    assert.deepEqual((await api(env, 'mfa', 'GET', { cookie: u.cookie })).body, { available: true, enabled: true, recoveryCodesLeft: 8 });
    assert.ok(env.sql.prepare("SELECT 1 FROM audit_log WHERE action = 'mfa.enabled'").get());
});

test('mfa is unavailable, not silently insecure, when the encryption key is not configured', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'No Key Agency' });
    assert.equal((await api(env, 'mfa', 'GET', { cookie: u.cookie })).body.available, false);
    assert.equal((await api(env, 'mfa', 'POST', { cookie: u.cookie, body: { action: 'begin', password: u.password } })).status, 503);
});

test('mfa sign-in: a right password alone gives no session; a code (or recovery code) is needed; codes cannot be replayed', async () => {
    const env = mkEnv();
    const u = await signUp(env, { orgName: 'Login Agency' });
    const { secret, recoveryCodes } = await enrol(env, u);
    const login = () => api(env, 'auth/login', 'POST', { body: { email: u.email, password: u.password } });

    const first = await login();
    assert.equal(first.status, 200);
    assert.equal(first.body.mfaRequired, true);
    assert.equal(first.cookie, null, 'no session cookie after the password step');
    assert.ok(first.body.mfaToken);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)').get(u.email).n, 1, 'only the sign-up session exists');
    assert.equal((await api(env, 'auth/login', 'POST', { body: { email: u.email, password: 'wrong-password-123' } })).status, 401);

    const second = (tok, code) => api(env, 'auth/mfa', 'POST', { body: { mfaToken: tok, code } });
    assert.equal((await second('not-a-real-token-not-a-real-token', '123456')).status, 401);
    assert.equal((await second(first.body.mfaToken, '000000')).status, 401, 'wrong code');
    // Pin the code to the step actually accepted. Replay protection is per 30-second step (totp_last_step), so recomputing
    // from the live clock hands over a fresh code if the test straddles a step boundary, and the replay assertion then fails
    // at random. Replaying the very code that was accepted is what "cannot be replayed" means, at any clock position.
    const usedAt = Date.now();
    const good = await second(first.body.mfaToken, await totpCode(secret, usedAt));
    assert.equal(good.status, 200);
    assert.ok(good.cookie, 'a session is issued after the second step');
    assert.equal((await api(env, 'plan', 'GET', { cookie: good.cookie })).status, 200);

    // The same token cannot be used again, and the same code cannot be replayed on a new sign-in.
    assert.equal((await second(first.body.mfaToken, await totpCode(secret, usedAt))).status, 401);
    const again = await login();
    assert.equal((await second(again.body.mfaToken, await totpCode(secret, usedAt))).status, 401, 'the step was already used');

    // A recovery code works once.
    const rec = await login();
    const viaRecovery = await second(rec.body.mfaToken, recoveryCodes[0]);
    assert.equal(viaRecovery.status, 200);
    assert.equal(viaRecovery.body.usedRecoveryCode, true);
    const rec2 = await login();
    assert.equal((await second(rec2.body.mfaToken, recoveryCodes[0])).status, 401, 'a recovery code is single use');
    assert.equal((await second(rec2.body.mfaToken, recoveryCodes[1])).status, 200);
});

test('mfa sign-in: guessing is capped', async () => {
    const env = mkEnv();
    const u = await signUp(env, { orgName: 'Guess Agency' });
    const { secret } = await enrol(env, u);
    const l = await api(env, 'auth/login', 'POST', { body: { email: u.email, password: u.password } });
    const statuses = [];
    for (let i = 0; i < 7; i++) statuses.push((await api(env, 'auth/mfa', 'POST', { body: { mfaToken: l.body.mfaToken, code: '000000' } })).status);
    assert.deepEqual(statuses.slice(0, 5), [401, 401, 401, 401, 401]);
    assert.equal(statuses[5], 429);
    assert.equal((await api(env, 'auth/mfa', 'POST', { body: { mfaToken: l.body.mfaToken, code: await totpCode(secret) } })).status, 429, 'even the right code is refused while locked');
});

test('mfa disable: needs password and a code; platform administrators cannot turn it off', async () => {
    const env = mkEnv();
    const u = await signUp(env, { orgName: 'Disable Agency' });
    const { secret } = await enrol(env, u);
    const off = (body) => api(env, 'mfa', 'POST', { cookie: u.cookie, body: { action: 'disable', ...body } });
    assert.equal((await off({ password: 'wrong-password-123', code: await totpCode(secret) })).status, 401);
    assert.equal((await off({ password: u.password, code: '000000' })).status, 400);
    env.sql.prepare('UPDATE users SET platform_admin = 1 WHERE email = ?').run(u.email);
    assert.equal((await off({ password: u.password, code: await totpCode(secret) })).status, 403);
    env.sql.prepare('UPDATE users SET platform_admin = 0 WHERE email = ?').run(u.email);
    assert.equal((await off({ password: u.password, code: await totpCode(secret) })).status, 200);
    assert.equal((await api(env, 'mfa', 'GET', { cookie: u.cookie })).body.enabled, false);
    const login = await api(env, 'auth/login', 'POST', { body: { email: u.email, password: u.password } });
    assert.ok(login.cookie && !login.body.mfaRequired, 'sign-in is back to password only');
});

test('named platform admins: only count while their two-step sign-in is on', async () => {
    const env = mkEnv();
    const u = await signUp(env, { orgName: 'Platform Team' });
    const other = await signUp(env, { orgName: 'Ordinary Agency' });
    env.sql.prepare('UPDATE users SET platform_admin = 1 WHERE email = ?').run(u.email);
    assert.equal((await api(env, 'trials', 'GET', { cookie: u.cookie })).status, 403, 'flag alone is not enough');
    await enrol(env, u);
    assert.equal((await api(env, 'trials', 'GET', { cookie: u.cookie })).status, 200, 'with two-step sign-in on, they are an admin');
    assert.equal((await api(env, 'trials', 'GET', { cookie: other.cookie })).status, 403, 'everyone else is still refused');
});
