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
