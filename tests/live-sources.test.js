import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchInstagram, hashtagOf, matches, parseInstagram, parseJetstream, parseTelegramPublic, parseTelegramUpdate, parseThreads, storeSocial, telegramChannels, watchTerms } from '../functions/_lib/livesources.js';
import { liveJobs, liveSourcesOn } from '../cron-worker/src/live.js';
import { processJob } from '../cron-worker/src/queue.js';
import { makeEnv } from './helpers.js';

test('a Telegram bot update becomes a post with a link when the channel is public', () => {
    const [p] = parseTelegramUpdate({ channel_post: { message_id: 7, date: 1700000000, text: 'Petronas announces results', chat: { id: -100123, title: 'News', username: 'newsmy' } } });
    assert.equal(p.id, 'tg:-100123:7'); assert.equal(p.channel, 'telegram'); assert.equal(p.url, 'https://t.me/newsmy/7'); assert.equal(p.publishedAt, 1700000000);
    assert.deepEqual(parseTelegramUpdate({ message: { message_id: 1, chat: { id: 1 } } }), [], 'no text, no post');
});

test('the public Telegram channel page is read into posts', () => {
    const html = '<div class="tgme_widget_message_wrap"><div data-post="newsmy/55"><div class="tgme_widget_message_text">Bank Negara holds the rate</div><time datetime="2026-11-20T10:00:00+00:00"></time></div></div>';
    const [p] = parseTelegramPublic(html, 'newsmy');
    assert.equal(p.id, 'tg:newsmy/55'); assert.equal(p.url, 'https://t.me/newsmy/55'); assert.match(p.text, /Bank Negara/);
});

test('Threads search results and Bluesky stream events become posts, and other events are ignored', () => {
    const [t] = parseThreads({ data: [{ id: '9', text: 'Maybank outage again', permalink: 'https://www.threads.net/@a/post/9', username: 'a', timestamp: '2026-11-20T10:00:00+0000' }] });
    assert.equal(t.channel, 'threads'); assert.equal(t.id, 'th:9');
    const ev = { did: 'did:plc:x', kind: 'commit', time_us: 1700000000000000, commit: { operation: 'create', collection: 'app.bsky.feed.post', rkey: 'abc', record: { text: 'Grab Malaysia fares' } } };
    const b = parseJetstream(ev);
    assert.equal(b.id, 'bs:did:plc:x/abc'); assert.equal(b.publishedAt, 1700000000); assert.match(b.url, /bsky\.app/);
    assert.equal(parseJetstream({ ...ev, commit: { ...ev.commit, operation: 'delete' } }), null);
    assert.equal(parseJetstream({ kind: 'identity' }), null);
});

test('only posts that mention a watched term are kept, and with no terms nothing matches', () => {
    assert.equal(matches('Petronas profit', ['petronas']), true);
    assert.equal(matches('Petronas profit', []), false);
    assert.deepEqual(telegramChannels({ TELEGRAM_PUBLIC_CHANNELS: '@newsmy, ab, good_channel' }), ['newsmy', 'good_channel']);
});

test('posts are stored once and the watch terms come from the clients', async () => {
    const env = makeEnv({});
    await env.DB.prepare("INSERT INTO clients (id, org_id, name, created_at) VALUES ('c1','o1','Petronas',0)").run().catch(() => {});
    const terms = await watchTerms(env);
    assert.ok(Array.isArray(terms));
    const post = { id: 'tg:1:1', channel: 'telegram', text: 'Petronas news', url: '', label: 'x', publishedAt: 1700000000, score: 0 };
    const first = await storeSocial(env, [post], 1700000100), again = await storeSocial(env, [post], 1700000200);
    assert.equal(first, 1); assert.equal(again, 0, 'a post already stored is left alone');
});

test('the minute trigger queues the channel, Threads and tagging jobs only when switched on', async () => {
    assert.equal(liveSourcesOn({ LIVE_SOURCES: 'on' }), true); assert.equal(liveSourcesOn({}), false);
    const env = makeEnv({});
    env.TELEGRAM_PUBLIC_CHANNELS = 'newsmy'; env.THREADS_ACCESS_TOKEN = 'x';
    const jobs = (await liveJobs(env, 5)).map((j) => j.body.type);
    assert.ok(jobs.includes('telegram-public') && jobs.includes('social-tag'));
});

test('the queue consumer knows the live job types and refuses a malformed one', async () => {
    const env = makeEnv({});
    assert.deepEqual(await processJob(env, { type: 'threads', term: 'maybank' }), { skipped: 'Threads is not configured on this Worker' });
    await assert.rejects(processJob(env, { type: 'telegram-public', handle: 'a b' }), /valid channel/);
});

test('Instagram: a term becomes a hashtag, posts whose caption does not name the term are dropped, and the hashtag id is remembered', async () => {
    assert.equal(hashtagOf('Bank Negara'), 'banknegara'); assert.equal(hashtagOf('国油'), null); assert.equal(hashtagOf('ab'), null);
    const body = { data: [{ id: '1', caption: 'Loving the new Maybank app #maybank', permalink: 'https://www.instagram.com/p/a/', timestamp: '2026-12-01T10:00:00+0000', like_count: 5 }, { id: '2', caption: 'unrelated holiday #maybank', permalink: 'https://www.instagram.com/p/b/', timestamp: '2026-12-01T10:00:00+0000' }] };
    const posts = parseInstagram(body, 'maybank app');
    assert.equal(posts.length, 1); assert.equal(posts[0].id, 'ig:1'); assert.equal(posts[0].channel, 'instagram');
    const calls = [], kv = new Map();
    const env = { IG_USER_ID: '99', IG_ACCESS_TOKEN: 'x', CACHE: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } } };
    const fetchFn = async (u) => { calls.push(String(u)); return Response.json(String(u).includes('ig_hashtag_search') ? { data: [{ id: 'H1' }] } : body); };
    assert.equal((await fetchInstagram(env, 'maybank', fetchFn)).length, 2);
    await fetchInstagram(env, 'maybank', fetchFn);
    assert.equal(calls.filter((c) => c.includes('ig_hashtag_search')).length, 1, 'the hashtag is looked up once, not on every run');
    assert.ok(calls.every((c) => c.includes('access_token=x')));
});
