import test from 'node:test';
import assert from 'node:assert/strict';
import { emailConfigured, sendEmail } from '../functions/_lib/email.js';

const msg = { to: 'a@example.my', subject: 'Hello', text: 'Hi there' };

test('email is configured by a binding or by the mailer relay, and by neither when settings are missing', () => {
    assert.equal(emailConfigured({}), false);
    assert.equal(emailConfigured({ EMAIL_FROM: 'x@y.my' }), false);
    assert.equal(emailConfigured({ MAIL_RELAY_URL: 'https://m.example', MAIL_RELAY_SECRET: 's' }), false, 'a sender is needed too');
    assert.equal(emailConfigured({ MAIL_RELAY_URL: 'https://m.example', MAIL_RELAY_SECRET: 's', EMAIL_FROM: 'x@y.my' }), true);
    assert.equal(emailConfigured({ EMAIL: { send: async () => {} }, EMAIL_FROM: 'x@y.my' }), true);
});

test('with a binding, the binding sends and the relay is not called', async () => {
    const real = globalThis.fetch, sent = []; globalThis.fetch = async () => { throw new Error('relay must not be called'); };
    try {
        const r = await sendEmail({ EMAIL: { send: async (m) => { sent.push(m); } }, EMAIL_FROM: 'x@y.my', MAIL_RELAY_URL: 'https://m.example', MAIL_RELAY_SECRET: 's' }, msg);
        assert.equal(r.sent, true); assert.equal(sent.length, 1);
    } finally { globalThis.fetch = real; }
});

test('with the relay, the message goes to the mailer with the shared secret in a header, never in the body', async () => {
    const real = globalThis.fetch, calls = [];
    globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response('{"ok":true}', { status: 200 }); };
    try {
        const r = await sendEmail({ MAIL_RELAY_URL: 'https://m.example', MAIL_RELAY_SECRET: 'topsecret', EMAIL_FROM: 'x@y.my' }, msg);
        assert.equal(r.sent, true);
        assert.equal(calls[0].url, 'https://m.example');
        assert.equal(calls[0].init.headers['X-Mailer-Secret'], 'topsecret');
        assert.doesNotMatch(calls[0].init.body, /topsecret/);
        assert.deepEqual(JSON.parse(calls[0].init.body), { to: 'a@example.my', subject: 'Hello', text: 'Hi there' });
    } finally { globalThis.fetch = real; }
});

test('a refused or failed relay call is reported as not sent, without throwing and without leaking the secret', async () => {
    const real = globalThis.fetch, errs = []; const oe = console.error; console.error = (...a) => errs.push(a.join(' '));
    try {
        globalThis.fetch = async () => new Response('{"ok":false,"error":"E_SENDER_NOT_VERIFIED"}', { status: 502 });
        const env = { MAIL_RELAY_URL: 'https://m.example', MAIL_RELAY_SECRET: 'topsecret', EMAIL_FROM: 'x@y.my' };
        assert.deepEqual(await sendEmail(env, msg), { sent: false, reason: 'E_SENDER_NOT_VERIFIED' });
        globalThis.fetch = async () => { throw new Error('network down'); };
        assert.equal((await sendEmail(env, msg)).sent, false);
        assert.doesNotMatch(errs.join('\n'), /topsecret/);
        assert.deepEqual(await sendEmail({}, msg), { sent: false, reason: 'not_configured' });
    } finally { globalThis.fetch = real; console.error = oe; }
});

test('email can be sent through the Cloudflare Email Service REST API with a token, account id and sender', async () => {
    const env = { CF_EMAIL_TOKEN: 'tok', CF_ACCOUNT_ID: 'acc123', EMAIL_FROM: 'noreply@prvail.my' };
    assert.equal(emailConfigured(env), true);
    assert.equal(emailConfigured({ CF_EMAIL_TOKEN: 'tok', EMAIL_FROM: 'x@y.my' }), false, 'needs the account id too');
    assert.equal(emailConfigured({ CF_EMAIL_TOKEN: 'tok', CF_EMAIL_ID: 'acc123', EMAIL_FROM: 'x@y.my' }), true, 'CF_EMAIL_ID is accepted as the account id');
    const real = globalThis.fetch; let seen;
    globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ success: true }), { status: 200 }); };
    try {
        assert.deepEqual(await sendEmail(env, msg), { sent: true });
        assert.equal(seen.url, 'https://api.cloudflare.com/client/v4/accounts/acc123/email/sending/send');
        assert.equal(seen.init.headers.Authorization, 'Bearer tok');
        const body = JSON.parse(seen.init.body);
        assert.equal(body.from, 'noreply@prvail.my'); assert.equal(body.to, 'a@example.my');
        globalThis.fetch = async () => new Response(JSON.stringify({ errors: [{ code: 'E_SENDER_NOT_VERIFIED' }] }), { status: 403 });
        assert.deepEqual(await sendEmail(env, msg), { sent: false, reason: 'E_SENDER_NOT_VERIFIED' });
    } finally { globalThis.fetch = real; }
});
