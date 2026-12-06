import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMail } from '../mail-relay/src/index.js';

const SECRET = 'a-long-random-relay-secret';

function envWith(send) {
    return { MAIL_RELAY_SECRET: SECRET, EMAIL_FROM: 'welcome@prvail.my', EMAIL: { send } };
}
const post = (body, secret = SECRET) => handleMail(new Request('https://mailer.example.com/', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mailer-Secret': secret }, body: JSON.stringify(body),
}), envWith(async () => ({ messageId: 'x' })));

test('mailer: only a POST with the shared secret is accepted', async () => {
    const env = envWith(async () => ({ messageId: 'x' }));
    assert.equal((await handleMail(new Request('https://mailer.example.com/', { method: 'GET' }), env)).status, 405);
    assert.equal((await post({ to: 'a@b.co', subject: 's' }, 'wrong')).status, 401);
    assert.equal((await handleMail(new Request('https://mailer.example.com/', { method: 'POST', headers: { 'X-Mailer-Secret': SECRET }, body: 'not json' }), env)).status, 400);
});

test('mailer: a message needs a real address and a subject, and sends as EMAIL_FROM', async () => {
    assert.equal((await post({ to: 'not-an-address', subject: 's' })).status, 400);
    assert.equal((await post({ to: 'a@b.co', subject: '' })).status, 400);
    const sent = [];
    const env = envWith(async (m) => { sent.push(m); return { messageId: 'x' }; });
    const res = await handleMail(new Request('https://mailer.example.com/', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mailer-Secret': SECRET },
        body: JSON.stringify({ to: 'tester@example.com', subject: 'Your trial', text: 't', html: '<p>h</p>' }),
    }), env);
    assert.equal(res.status, 200);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].from, 'welcome@prvail.my');
    assert.equal(sent[0].to, 'tester@example.com');
    assert.equal(sent[0].subject, 'Your trial');
    assert.equal(sent[0].html, '<p>h</p>');
});

test('mailer: no binding is a refusal, not a silent success; a failed send is a 502', async () => {
    const noBinding = { MAIL_RELAY_SECRET: SECRET, EMAIL_FROM: 'welcome@prvail.my' };
    assert.equal((await handleMail(new Request('https://mailer.example.com/', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mailer-Secret': SECRET },
        body: JSON.stringify({ to: 'a@b.co', subject: 's' }),
    }), noBinding)).status, 503);
    const broken = envWith(async () => { throw new Error('domain not onboarded'); });
    assert.equal((await handleMail(new Request('https://mailer.example.com/', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mailer-Secret': SECRET },
        body: JSON.stringify({ to: 'a@b.co', subject: 's' }),
    }), broken)).status, 502);
});
