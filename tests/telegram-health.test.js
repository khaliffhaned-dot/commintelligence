import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, bizSignUp, site } from './helpers.js';
import { channelStatus, checkTelegramChannel, decodeHtml, inspectTelegramPage, parseTelegramPublic, recordChannelHealth } from '../functions/_lib/livesources.js';
import { processJob } from '../cron-worker/src/queue.js';

// A page shaped like the real https://t.me/s/<channel>: message wraps with data-post, text, a photo-only post, time, and entities in the text.
const PAGE = `<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="newsmy/10">
<div class="tgme_widget_message_text js-message_text" dir="auto">Maybank &amp; CIMB raise rates<br/>Read &quot;more&quot; &#33;</div><a class="tgme_widget_message_date"><time datetime="2026-12-10T08:00:00+00:00" class="time">16:00</time></a></div></div>
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message" data-post="newsmy/11"><a class="tgme_widget_message_photo_wrap"></a><a><time datetime="2026-12-10T09:00:00+00:00"></time></a></div></div>`;
const res = (status, body = '') => async () => ({ ok: status >= 200 && status < 300, status, text: async () => body });

test('entities in a channel page are turned back into text, and a photo-only post is counted but not stored', () => {
    assert.equal(decodeHtml('A &amp; B &quot;x&quot; &#33; &#x41; &unknown;'), 'A & B "x" ! A &unknown;');
    const posts = parseTelegramPublic(PAGE, 'newsmy');
    assert.equal(posts.length, 1);
    assert.equal(posts[0].text, 'Maybank & CIMB raise rates Read "more" !');
    assert.deepEqual(inspectTelegramPage(PAGE), { messages: 2, withText: 1, newest: Math.floor(new Date('2026-12-10T09:00:00Z').getTime() / 1000) });
});

test('checkTelegramChannel tells a working page, an empty preview, an HTTP error and a network failure apart', async () => {
    const ok = await checkTelegramChannel('newsmy', res(200, PAGE));
    assert.deepEqual([ok.ok, ok.messages, ok.posts.length], [true, 2, 1]);
    const empty = await checkTelegramChannel('private_one', res(200, '<html><div class="tgme_page">Telegram channel</div></html>'));
    assert.deepEqual([empty.ok, empty.messages], [true, 0]);
    assert.equal((await checkTelegramChannel('gone', res(404))).error, 'Telegram answered HTTP 404');
    const down = await checkTelegramChannel('x'.repeat(5), async () => { throw new Error('connect refused'); });
    assert.deepEqual([down.ok, down.http, down.error], [false, null, 'connect refused']);
});

test('channelStatus gives plain words: working, quiet, no preview, failing, stale, waiting', () => {
    const now = 10000, row = (o) => ({ last_run: now - 60, last_ok: now - 60, messages: 5, matched: 2, last_error: null, failures: 0, ...o });
    assert.equal(channelStatus(row({}), now).state, 'working');
    assert.match(channelStatus(row({ matched: 0 }), now).hint, /nothing was stored/);
    assert.equal(channelStatus(row({ messages: 0 }), now).state, 'no_preview');
    assert.equal(channelStatus(row({ failures: 2, last_error: 'HTTP 404' }), now).state, 'failing');
    assert.equal(channelStatus(row({ last_run: now - 2000 }), now).state, 'stale');
    assert.equal(channelStatus(null, now).state, 'waiting');
});

test('the queue records each channel read, stores only matching posts, and a failed read is retried and shows as failing', async () => {
    const env = makeEnv({});
    const u = await bizSignUp(env, { orgName: 'Queue Agency' });
    await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });
    const out = await processJob(env, { type: 'telegram-public', handle: 'newsmy' }, { now: 5000, fetchFn: res(200, PAGE) });
    assert.equal(out.added, 1);
    let h = env.sql.prepare("SELECT * FROM channel_health WHERE handle = 'newsmy'").get();
    assert.deepEqual([h.messages, h.with_text, h.matched, h.failures, h.last_ok], [2, 1, 1, 0, 5000]);
    await assert.rejects(processJob(env, { type: 'telegram-public', handle: 'newsmy' }, { now: 5100, fetchFn: res(500) }), /HTTP 500/);
    h = env.sql.prepare("SELECT * FROM channel_health WHERE handle = 'newsmy'").get();
    assert.deepEqual([h.failures, h.last_http, h.last_ok], [1, 500, 5000], 'the last good read is kept');
});

test('GET /api/telegram-health lists channels in plain words and the webhook state; POST checks one channel live and limits abuse', async () => {
    const env = makeEnv({});
    const u = await bizSignUp(env, { orgName: 'Tg' });
    await recordChannelHealth(env, { handle: 'newsmy', ok: true, http: 200, messages: 20, withText: 18, newest: 1, error: '' }, 3, Math.floor(Date.now() / 1000));
    await recordChannelHealth(env, { handle: 'deadone', ok: false, http: 404, messages: 0, withText: 0, newest: 0, error: 'Telegram answered HTTP 404' }, 0, Math.floor(Date.now() / 1000));
    const g = await api(env, 'telegram-health', 'GET', { cookie: u.cookie });
    assert.equal(g.status, 200);
    assert.deepEqual(g.body.webhook, { enabled: false });
    const by = Object.fromEntries(g.body.channels.map((c) => [c.handle, c.state]));
    assert.equal(by.newsmy, 'working'); assert.equal(by.deadone, 'failing', 'one failed read is shown; two in a row is failing');
    assert.equal(g.body.summary.total, 2);
    assert.equal((await api(env, 'telegram-health', 'POST', { cookie: u.cookie, body: { handle: 'a b' } })).status, 400);
    env.TELEGRAM_WEBHOOK_SECRET = 's';
    assert.equal((await api(env, 'telegram-health', 'GET', { cookie: u.cookie })).body.webhook.enabled, true);
});
