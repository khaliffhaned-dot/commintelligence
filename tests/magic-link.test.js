import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, tokenFromLink } from './helpers.js';

const withMail = () => makeEnv({ email: true, ai: { run: async () => ({ response: '{}' }) } });
const lastMail = (env) => env.outbox[env.outbox.length - 1];
const ask = (env, email) => api(env, 'auth/magic', 'POST', { body: { email } });
const redeem = (env, token) => api(env, 'auth/magic', 'POST', { body: { token } });

test('an account asks for a link, gets it by email, and the link signs them in once', async () => {
    const env = withMail();
    const u = await signUp(env, { email: 'person@example.com' });
    const before = env.outbox.length;
    const r = await ask(env, 'Person@Example.com');
    assert.equal(r.status, 200);
    assert.equal(env.outbox.length, before + 1, 'one email was sent');
    const mail = lastMail(env);
    assert.equal(mail.to, 'person@example.com');
    assert.match(mail.subject, /sign-in link/i);
    const token = tokenFromLink(mail.text, 'magic');
    assert.ok(token.length > 20);

    const ok = await redeem(env, token);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.user.email, 'person@example.com');
    assert.ok(ok.cookie, 'a session cookie is set');
    const me = await api(env, 'auth/me', 'GET', { cookie: ok.cookie });
    assert.equal(me.body.authenticated, true);
    assert.equal(me.body.org.id, u.org.id);
    assert.equal(me.body.user.emailVerified, true, 'the link reached their inbox, so the address is confirmed');
    assert.equal(env.sql.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'login.success.link'").get().n, 1, 'recorded in the audit log');

    const again = await redeem(env, token);
    assert.equal(again.status, 400, 'a link works once');
    assert.equal(again.cookie, null);
});

test('it never reveals whether an account exists, never creates one, and skips the reserved admin address', async () => {
    const env = withMail();
    await signUp(env, { email: 'person@example.com' });
    const known = await ask(env, 'person@example.com');
    const before = env.outbox.length;
    const unknown = await ask(env, 'stranger@example.com');
    const admin = await ask(env, 'admin@prvail.local');
    const junk = await ask(env, 'not-an-email');
    assert.deepEqual(unknown.body, known.body, 'the same answer');
    assert.deepEqual(admin.body, known.body);
    assert.deepEqual(junk.body, known.body);
    assert.equal(env.outbox.length, before, 'no email goes to an unknown or reserved address');
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM users').get().n, 1, 'no account was created');
});

test('a link that is unknown, expired or meant for something else does nothing', async () => {
    const env = withMail();
    await signUp(env, { email: 'person@example.com' });
    await ask(env, 'person@example.com');
    const token = tokenFromLink(lastMail(env).text, 'magic');
    assert.equal((await redeem(env, 'x'.repeat(40))).status, 400, 'unknown');
    assert.equal((await redeem(env, '')).status, 400);
    env.sql.prepare("UPDATE auth_tokens SET expires_at = 1 WHERE purpose = 'magic'").run();
    assert.equal((await redeem(env, token)).status, 400, 'expired');

    // a password-reset token cannot be used to sign in
    await api(env, 'auth/forgot', 'POST', { body: { email: 'person@example.com' } });
    const reset = tokenFromLink(lastMail(env).text, 'reset');
    assert.equal((await redeem(env, reset)).status, 400);
});

test('a new request cancels the earlier link, and requests are limited per address', async () => {
    const env = withMail();
    await signUp(env, { email: 'person@example.com' });
    await ask(env, 'person@example.com');
    const first = tokenFromLink(lastMail(env).text, 'magic');
    await ask(env, 'person@example.com');
    const second = tokenFromLink(lastMail(env).text, 'magic');
    assert.equal((await redeem(env, first)).status, 400, 'the older link is cancelled');
    assert.equal((await redeem(env, second)).status, 200);
    for (let i = 0; i < 4; i++) await ask(env, 'person@example.com');
    assert.equal((await ask(env, 'person@example.com')).status, 429, 'five a hour, then it stops');
});

test('an account with two-step sign-in still has to give its code, and gets no session from the link alone', async () => {
    const env = withMail();
    await signUp(env, { email: 'person@example.com' });
    env.sql.prepare("UPDATE users SET totp_secret_enc = 'x', totp_enabled_at = 5 WHERE email = 'person@example.com'").run();
    await ask(env, 'person@example.com');
    const r = await redeem(env, tokenFromLink(lastMail(env).text, 'magic'));
    assert.equal(r.status, 200);
    assert.equal(r.body.mfaRequired, true);
    assert.ok(r.body.mfaToken);
    assert.equal(r.cookie, null);
});

test('when email is not set up the answer says so instead of pretending to send', async () => {
    const env = makeEnv();
    await signUp(env, { email: 'person@example.com' });
    const r = await ask(env, 'person@example.com');
    assert.equal(r.status, 503);
    assert.equal(r.body.code, 'email_off');
});

test('the page reads the new link kind, opens itself for it, and redeems it with a POST rather than by opening the address', async () => {
    const fs = await import('node:fs');
    const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    assert.match(tsx, /for \(const k of \['reset', 'invite', 'verify', 'trial', 'magic'\] as const\)/, 'the token is read, then removed from the address');
    assert.match(tsx, /\[\?&\]\(trial\|invite\|reset\|verify\|magic\)=/, 'the page opens its sign-in screen by itself');
    assert.match(tsx, /fetch\('\/api\/auth\/magic'|apiFetch\('\/api\/auth\/magic', \{ method: 'POST'/, 'redeemed by a POST from the page');
    assert.match(tsx, /data-mode="magic">Email me a sign-in link/);
});
