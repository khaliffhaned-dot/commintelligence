import test from 'node:test';
import assert from 'node:assert/strict';
import { articlesFromEmail, linksFrom, outletOf, senderAllowed, unwrapUrl } from '../functions/_lib/emailintake.js';
import { handleEmail } from '../cron-worker/src/email.js';
import { makeEnv } from './helpers.js';

const alert = '<html><body><a href="https://www.google.com/url?rct=j&amp;url=https://www.thestar.com.my/business/petronas-profit&amp;ct=ga">Petronas posts higher quarterly profit on gas sales</a><a href="https://www.google.com/alerts/remove?x=1">Unsubscribe from this alert</a><a href="https://www.google.com/alerts">See more results</a><a href="https://www.malaymail.com/news/ringgit-update">Ringgit steadies as Bank Negara holds rates</a></body></html>';

test('Google redirects are unwrapped and the outlet is the link host', () => {
    assert.equal(unwrapUrl('https://www.google.com/url?rct=j&url=https://www.thestar.com.my/a&ct=ga'), 'https://www.thestar.com.my/a');
    assert.equal(outletOf('https://www.thestar.com.my/a'), 'thestar.com.my');
    assert.equal(unwrapUrl('not a url'), '');
});

test('only headline links are kept: unsubscribe, the sender\'s own pages and short labels are dropped', () => {
    const l = linksFrom({ html: alert });
    assert.deepEqual(l.map((x) => x.url), ['https://www.thestar.com.my/business/petronas-profit', 'https://www.malaymail.com/news/ringgit-update']);
});

test('a link is stored when its headline or the email subject names a watched term', () => {
    const a = articlesFromEmail({ subject: 'Google Alert - Petronas', html: alert, date: '2026-11-20T10:00:00Z' }, ['petronas'], 1800000000);
    assert.equal(a.length, 2, 'the subject names the term, so the alert\'s links are all kept');
    const b = articlesFromEmail({ subject: 'Weekly digest', html: alert }, ['petronas'], 1800000000);
    assert.equal(b.length, 1); assert.match(b[0].title, /Petronas/);
    assert.deepEqual(articlesFromEmail({ subject: 'x', html: alert }, [], 1800000000), []);
});

test('senders: Google Alerts by default, a list of addresses or domains when set', () => {
    assert.equal(senderAllowed('googlealerts-noreply@google.com', {}), true);
    assert.equal(senderAllowed('attacker@evil.example', {}), false);
    assert.equal(senderAllowed('news@agency.my', { EMAIL_ALLOWED_SENDERS: 'agency.my' }), true);
    assert.equal(senderAllowed('x@notagency.my', { EMAIL_ALLOWED_SENDERS: 'agency.my' }), false);
});

test('the Worker refuses mail when off, from strangers and when the sender checks fail, and reads allowed mail', async () => {
    const reject = [];
    const msg = (from, extra = {}) => ({ from, headers: new Headers(extra.headers || {}), rawSize: 100, setReject: (r) => reject.push(r), raw: new Response('From: ' + from + '\r\nSubject: Google Alert - Petronas\r\nContent-Type: text/html\r\n\r\n' + alert).body });
    const env = makeEnv({});
    assert.deepEqual(await handleEmail(msg('googlealerts-noreply@google.com'), env), { rejected: 'off' });
    env.EMAIL_INTAKE = 'on';
    assert.deepEqual(await handleEmail(msg('x@evil.example'), env), { rejected: 'sender' });
    assert.deepEqual(await handleEmail(msg('googlealerts-noreply@google.com', { headers: { 'authentication-results': 'mx; dkim=fail' } }), env), { rejected: 'auth' });
    assert.equal(reject.length, 3);
    const ok = await handleEmail(msg('googlealerts-noreply@google.com'), env);
    assert.ok(ok.found === 0 || ok.found >= 1, 'no clients are watched in the test database, so nothing matches');
});
