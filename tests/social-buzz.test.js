import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, bizSignUp, site } from './helpers.js';
import { fetchTopic, parseTopic, topicSlug, SocialError } from '../functions/_lib/social-buzz.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('topic names: lower case, only allowed characters, spaces as dashes', () => {
    assert.deepEqual(['PRactitioners  Malaysia', 'Citaglobal Berhad (CGNE)', '$NVDA', '  --x--  ', '!!!'].map(topicSlug), ['practitioners-malaysia', 'citaglobal-berhad-cgne', '$nvda', 'x', '']);
});

test('reading a reply: counts, a weighted sentiment from per-network scores, networks in order, and nothing invented when a field is missing', () => {
    const p = parseTopic({ data: { num_posts: 281, interactions_24h: 323325, num_contributors: 198, types_count: { tiktok: 129, x: 99, youtube: 40, reddit: 0 }, types_sentiment: { tiktok: 60, x: 40, youtube: 80 } } });
    assert.deepEqual([p.available, p.mentions, p.interactions, p.contributors], [true, 281, 323325, 198]);
    assert.deepEqual(p.byNetwork.map((x) => x.network), ['TikTok', 'X', 'YouTube'], 'zero counts left out, biggest first, with friendly names');
    assert.equal(p.sentiment, Math.round((129 * 60 + 99 * 40 + 40 * 80) / 268));
    assert.equal(parseTopic({ data: { sentiment: 140, num_posts: 1 } }).sentiment, 100, 'kept inside 0 to 100');
    const none = parseTopic({ data: {} });
    assert.deepEqual([none.available, none.mentions, none.sentiment, none.byNetwork], [false, null, null, []]);
    assert.equal(parseTopic(null).available, false);
    assert.equal(parseTopic({ data: { num_posts: '' } }).mentions, null);
});

test('fetching: the key goes in a header and never in the address; a missing topic is "no data"; bad key, busy and broken replies become plain messages with no upstream text', async () => {
    const calls = [];
    const f = (status, body) => async (url, init) => { calls.push({ url, init }); return { status, ok: status >= 200 && status < 300, json: async () => { if (body === undefined) throw new Error('bad json'); return body; } }; };
    const env = { LUNARCRUSH_API_KEY: 'SECRET-KEY-123' };
    const ok = await fetchTopic(env, 'maybank', f(200, { data: { num_posts: 5 } }));
    assert.equal(ok.mentions, 5);
    assert.equal(calls[0].url, 'https://lunarcrush.com/api4/public/topic/maybank/v1');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer SECRET-KEY-123');
    assert.ok(!calls[0].url.includes('SECRET'));
    assert.equal((await fetchTopic(env, 'x', f(404, {}))).available, false);
    for (const [status, re, code] of [[401, /not set up correctly/, 503], [403, /not set up correctly/, 503], [429, /credits/, 503], [500, /could not answer/, 502]]) {
        await assert.rejects(fetchTopic(env, 'x', f(status, { error: 'upstream secret detail' })), (e) => e instanceof SocialError && re.test(e.message) && e.status === code && !/upstream|SECRET/.test(e.message));
    }
    await assert.rejects(fetchTopic(env, 'x', f(200, undefined)), /unreadable/);
    await assert.rejects(fetchTopic(env, 'x', async () => { throw new Error('network SECRET-KEY-123'); }), (e) => /could not be reached/.test(e.message) && !/SECRET/.test(e.message));
    assert.equal((await fetchTopic({ ...env, LUNARCRUSH_API_BASE: 'https://example.test/api/' }, 'a', f(200, {}))) && calls.at(-1).url, 'https://example.test/api/topic/a/v1');
});

async function setup(extra = {}) {
    const kv = new Map();
    const env = makeEnv({ extra: { CACHE: { get: async (k) => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => { kv.set(k, v); } }, ...extra } });
    const u = await bizSignUp(env, { orgName: 'Agency' });
    const id = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Citaglobal', { industry: 'Energy & Utilities' }) })).body.id;
    return { env, u, id, kv };
}

test('route: not set up says so plainly; only the client\'s own name or watchlist terms can be looked up; another organisation\'s client is not found', async () => {
    const { env, u, id } = await setup();
    const r = await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: '?clientId=' + id });
    assert.deepEqual([r.status, r.body.code], [503, 'not_configured']);
    env.LUNARCRUSH_API_KEY = 'k';
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => ({ data: { num_posts: 2, interactions_24h: 10, num_contributors: 2 } }) });
    try {
        assert.equal((await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: `?clientId=${id}&term=bitcoin` })).status, 400, 'a free-typed topic is refused');
        assert.equal((await api(env, 'social-pulse', 'GET', {})).status, 401);
        const other = await bizSignUp(env, { orgName: 'Other' });
        assert.equal((await api(env, 'social-pulse', 'GET', { cookie: other.cookie, qs: '?clientId=' + id })).status, 404);
        assert.equal((await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: '?clientId=' + id })).status, 200);
    } finally { globalThis.fetch = realFetch; }
});

test('route: a lookup is cached for 30 minutes (one credit, not two), limited per organisation, and never shows the key or upstream errors', async () => {
    const { env, u, id, kv } = await setup({ LUNARCRUSH_API_KEY: 'SECRET-KEY-123' });
    const realFetch = globalThis.fetch;
    let calls = 0, status = 200;
    globalThis.fetch = async () => { calls++; return { status, ok: status === 200, json: async () => ({ data: { num_posts: 7, interactions_24h: 100, num_contributors: 3, sentiment: 61 } }) }; };
    try {
        const first = await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: '?clientId=' + id });
        assert.deepEqual([first.body.mentions, first.body.sentiment, first.body.cached, first.body.term], [7, 61, false, 'Citaglobal']);
        const second = await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: '?clientId=' + id });
        assert.deepEqual([second.body.cached, calls], [true, 1], 'the second check cost nothing');
        assert.ok([...kv.keys()].every((k) => k === 'social:citaglobal'));
        kv.clear(); status = 401;
        const bad = await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: '?clientId=' + id });
        assert.equal(bad.status, 503);
        assert.doesNotMatch(JSON.stringify(bad.body), /SECRET|401|lunarcrush/i);
        status = 200;
        let limited;
        for (let i = 0; i < 31; i++) { kv.clear(); limited = await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: '?clientId=' + id }); }
        assert.equal(limited.status, 429);
    } finally { globalThis.fetch = realFetch; }
});

test('the screen: a card in Client Coverage that checks only when asked, and says what the data is and is not', () => {
    const tsx = read('../index.tsx');
    for (const t of [/id="cc-social-go"/, /\/api\/social-pulse\?clientId=/, /Social buzz, worldwide/, /Each check uses one credit and is reused for 30 minutes/, /may show little or nothing/, /No social data found for/, /Worldwide data, so check it is really about this client/, /positive share, an AI estimate/]) assert.match(tsx, t);
    assert.doesNotMatch(tsx.slice(tsx.indexOf('cc-social-go')), /api\/social-pulse[^`]*\bterm=/, 'the screen never sends a typed topic');
});

test('not set up: an owner is told what the site can see (a misspelt name, an empty value, or nothing), other people are not, and a blank value is not a key; names only, never values', async () => {
    const { env, u, id } = await setup();
    const hint = async () => (await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: '?clientId=' + id })).body;
    let b = await hint();
    assert.deepEqual(b.code, 'not_configured');
    assert.match(b.hint, /does not have a setting named LUNARCRUSH_API_KEY.*Production.*redeploy/);
    env.LUNARCRUSH_API_KE = 'SECRET-VALUE'; // a typo
    b = await hint();
    assert.match(b.hint, /does not have LUNARCRUSH_API_KEY\. It does have: LUNARCRUSH_API_KE\. Check the spelling\./);
    assert.doesNotMatch(JSON.stringify(b), /SECRET-VALUE/);
    delete env.LUNARCRUSH_API_KE;
    env.LUNARCRUSH_API_KEY = '   ';
    assert.match((await hint()).hint, /exists on this site but is empty/);
    const member = await (async () => { // a member is not an owner and gets no hint
        const { sha256 } = await import('../functions/_lib/intel.js');
        const mid = crypto.randomUUID(), token = 'tok-' + mid, now = Math.floor(Date.now() / 1000);
        env.sql.prepare('INSERT INTO users (id, email, name, password_hash, salt, created_at, email_verified_at) VALUES (?,?,?,?,?,?,?)').run(mid, 'm@example.com', 'M', 'ab'.repeat(32), '00'.repeat(16), now, now);
        env.sql.prepare('INSERT INTO memberships (user_id, org_id, role) VALUES (?,?,?)').run(mid, u.org.id, 'member');
        env.sql.prepare('INSERT INTO sessions (token_hash, user_id, org_id, created_at, expires_at, last_used_at) VALUES (?,?,?,?,?,?)').run(await sha256(token), mid, u.org.id, now, now + 99999, now);
        return { cookie: 'session=' + token };
    })();
    const mb = (await api(env, 'social-pulse', 'GET', { cookie: member.cookie, qs: '?clientId=' + id })).body;
    assert.equal(mb.code, 'not_configured');
    assert.equal(mb.hint, undefined);
    assert.match(read('../index.tsx'), /s\.error \+ \(s\.hint \? ' ' \+ s\.hint : ''\)/);
});

test('posts: friendly network names, up to 8 posts with web-address links only, and a separate cached lookup', async () => {
    const { networkLabel, parsePosts, fetchPosts, parseTopic } = await import('../functions/_lib/social-buzz.js');
    assert.deepEqual(['youtube-video', 'tweet', 'tiktok-video', 'reddit-post', 'NEWS', 'weird-thing'].map(networkLabel), ['YouTube', 'X', 'TikTok', 'Reddit', 'News', 'weird-thing']);
    assert.deepEqual(parseTopic({ data: { num_posts: 1, types_count: { 'youtube-video': 1 } } }).byNetwork, [{ network: 'YouTube', n: 1 }]);
    const posts = parsePosts({ data: Array.from({ length: 10 }, (_, i) => ({ post_title: ` Post  ${i} `, post_link: i === 1 ? 'javascript:alert(1)' : 'https://x.com/a/' + i, post_type: 'tweet', creator_display_name: 'Ann', interactions_24h: 5, post_created: 1800000000 })) });
    assert.equal(posts.length, 8);
    assert.deepEqual([posts[0].title, posts[0].url, posts[0].network, posts[0].creator, posts[0].interactions], ['Post 0', 'https://x.com/a/0', 'X', 'Ann', 5]);
    assert.equal(posts[1].url, null, 'only web addresses become links');
    assert.deepEqual(parsePosts({ data: [{}] }), []);
    const calls = [];
    const f = async (url) => { calls.push(url); return { status: 200, ok: true, json: async () => ({ data: [{ post_title: 'x', post_link: 'https://a.test/1' }] }) }; };
    assert.equal((await fetchPosts({ LUNARCRUSH_API_KEY: 'k' }, 'umno', f)).length, 1);
    assert.equal(calls[0], 'https://lunarcrush.com/api4/public/topic/umno/posts/v1');
    assert.deepEqual(await fetchPosts({ LUNARCRUSH_API_KEY: 'k' }, 'x', async () => ({ status: 404, ok: false, json: async () => ({}) })), []);
    await assert.rejects(fetchPosts({ LUNARCRUSH_API_KEY: 'k' }, 'x', async () => ({ status: 401, ok: false, json: async () => ({}) })), /not set up correctly/);

    const { env, u, id, kv } = await setup({ LUNARCRUSH_API_KEY: 'k' });
    const realFetch = globalThis.fetch; let n = 0;
    globalThis.fetch = async () => { n++; return { status: 200, ok: true, json: async () => ({ data: [{ post_title: 'Hello', post_link: 'https://x.com/p/1' }] }) }; };
    try {
        const a = await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: `?clientId=${id}&posts=1` });
        assert.deepEqual([a.status, a.body.posts[0].url, a.body.cached, a.body.term], [200, 'https://x.com/p/1', false, 'Citaglobal']);
        assert.equal((await api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: `?clientId=${id}&posts=1` })).body.cached, true);
        assert.equal(n, 1);
        assert.deepEqual([...kv.keys()], ['social-posts:citaglobal'], 'kept apart from the numbers');
    } finally { globalThis.fetch = realFetch; }
    const tsx = read('../index.tsx');
    for (const t of [/id="cc-social-posts"/, /&posts=1/, /Show top posts/, /target="_blank" rel="noopener noreferrer">\$\{escapeHtml\(p\.title \|\| 'Open the post'\)/, /check each one is really about this client/]) assert.match(tsx, t);
});

test('trial accounts: 5 social lookups a day that spend a credit (numbers and posts together), cached results are free, and a normal plan is not held to 5', async () => {
    const { env, u, id, kv } = await setup({ LUNARCRUSH_API_KEY: 'k' });
    const realFetch = globalThis.fetch; let calls = 0;
    globalThis.fetch = async () => { calls++; return { status: 200, ok: true, json: async () => ({ data: { num_posts: 1 } }) }; };
    const get = (extra = '') => api(env, 'social-pulse', 'GET', { cookie: u.cookie, qs: `?clientId=${id}${extra}` });
    try {
        env.sql.prepare('UPDATE orgs SET plan = ?, trial_ends_at = ? WHERE id = ?').run('free', Math.floor(Date.now() / 1000) + 86400 * 7, u.org.id);
        for (let i = 0; i < 4; i++) { kv.clear(); assert.equal((await get()).status, 200, 'lookup ' + (i + 1)); }
        assert.equal((await get('&posts=1')).status, 200, 'the 5th lookup, a posts lookup, counts with the numbers');
        assert.equal(calls, 5);
        assert.equal((await get('&posts=1')).body.cached, true, 'a reused result is free even after the limit');
        kv.clear();
        const sixth = await get();
        assert.deepEqual([sixth.status, sixth.body.code, sixth.body.limit], [429, 'trial_daily_limit', 5]);
        assert.match(sixth.body.error, /On a trial you can check social buzz 5 times a day/);
        assert.equal(calls, 5, 'the sixth cost nothing');

        env.sql.prepare('UPDATE orgs SET plan = ?, trial_ends_at = NULL WHERE id = ?').run('business', u.org.id);
        kv.clear();
        assert.equal((await get()).status, 200, 'a paid plan is not held to the trial limit');
    } finally { globalThis.fetch = realFetch; }
});

test('the landing page says what is covered now: social buzz, clips and paired client WhatsApp are in; Facebook Pages, Threads and Telegram are in; only live capture is still to come', () => {
    const html = read('../index.html');
    const cov = html.slice(html.indexOf('<div class="cov"'), html.indexOf('</section>', html.indexOf('<div class="cov"')));
    // the platforms now carry their logos (decorative spans), so the sentence is read as text
    assert.match(cov.replace(/<[^>]+>/g, ''), /Social buzz: X, TikTok, YouTube, Reddit, Instagram†/);
    assert.match(cov, /Broadcast, podcast and video clips you add‡/);
    assert.match(cov, /WhatsApp groups your client pairs§/, 'the moat is listed as covered, not as coming soon');
    assert.match(cov, /Only the client's own paired WhatsApp Business number; private groups are never scraped\./);
    assert.match(cov, /<h3>Coming soon<\/h3><ul class="cov__list cov__list--no"><li>Live broadcast capture<\/li><\/ul>/);
    assert.match(cov, /Facebook Page mentions and Threads mentions¶/);
    assert.match(cov, /Telegram groups the PRVAIL bot is added to¶/);
    assert.match(cov, /Anything under <em>Coming soon<\/em> is being built and is not monitored today\./, '"soon" never reads as "today"');
    assert.match(cov, /a small local brand may show little or nothing/);
    assert.match(cov, /PRVAIL does not record live broadcasts/);
    assert.doesNotMatch(cov, /<li>TikTok<\/li>|<li>X<\/li>/, 'TikTok and X are no longer listed as not covered');
    assert.match(html, /Worldwide social buzz and audio or video clips are added on demand./);
});

test('trial social buzz limit is per person: the 5 a day is counted for each user, not shared by the organisation', () => {
    const src = fs.readFileSync(new URL('../functions/api/social-pulse.js', import.meta.url), 'utf8');
    assert.ok(src.includes('social-day:${orgId}:${data.auth.user.id}'), 'the daily key includes the user');
    assert.ok(!src.includes('`social-day:${orgId}`'), 'and is no longer one count for the whole organisation');
    assert.match(src, /TRIAL_DAILY_LOOKUPS = 5/);
});
