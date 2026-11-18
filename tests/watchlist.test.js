import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, tokenFromLink, load, site } from './helpers.js';

const NOW = Math.floor(Date.now() / 1000);
const seed = (env, rows) => {
    let i = 0;
    for (const r of rows) {
        env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment) VALUES (?,?,?,?,?,?,?,?,?)')
            .run('i' + ++i, r.title, 'https://news.my/' + i, r.source || 'The Edge', r.at ?? NOW - 3600, NOW, 'f', 1, r.sentiment ?? null);
    }
};

test('normalizeWatchlist: tidies terms and enforces limits', async () => {
    const { normalizeWatchlist, LIMITS } = await load('functions/_lib/watchlist.js');
    const ok = normalizeWatchlist({ include: ['  Maybank ', 'maybank', 'Malayan  Banking'], exclude: ['Maybank Foundation'], competitors: [{ name: 'CIMB', terms: [] }, { name: 'cimb' }, { name: 'Public Bank', terms: ['Public Bank', 'PBB'] }] });
    assert.deepEqual(ok.value.include, ['Maybank', 'Malayan Banking'], 'trimmed, spaces collapsed, duplicates (any case) dropped');
    assert.deepEqual(ok.value.competitors.map((c) => c.name), ['CIMB', 'Public Bank'], 'duplicate competitor dropped');
    assert.deepEqual(ok.value.competitors[0].terms, ['CIMB'], 'a competitor with no terms uses its name');

    assert.ok(normalizeWatchlist({ include: [] }).error, 'needs at least one brand term');
    assert.ok(normalizeWatchlist({}).error);
    assert.ok(normalizeWatchlist({ include: ['a'] }).error, 'terms under 2 characters are refused');
    assert.ok(normalizeWatchlist({ include: ['x'.repeat(LIMITS.termMax + 1)] }).error);
    assert.ok(normalizeWatchlist({ include: Array.from({ length: LIMITS.include + 1 }, (_, i) => 'term' + i) }).error);
    assert.ok(normalizeWatchlist({ include: ['Maybank'], competitors: Array.from({ length: 6 }, (_, i) => ({ name: 'C' + i })) }).error);
    assert.ok(normalizeWatchlist('nope').error);
    assert.ok(normalizeWatchlist({ include: 'Maybank' }).error, 'terms must be a list');
    assert.equal(normalizeWatchlist(null).value, null, 'null clears');
});

test('matching: whole words, any case, aliases, exclusions, Chinese text', async () => {
    const { analyze } = await load('functions/_lib/watchlist.js');
    const row = (title, extra = {}) => ({ kind: 'news', id: title, title, url: 'u', source: 'S', publishedAt: NOW - 100, sentiment: 'Neutral', ...extra });
    const wl = { include: ['Maybank', 'Malayan Banking', '马来亚银行'], exclude: ['Maybank Foundation'], competitors: [{ name: 'CIMB', terms: ['CIMB'] }] };
    const rows = [
        row('Maybank posts record profit'),            // match
        row('MAYBANK raises dividend'),                 // case-insensitive
        row("Maybank's CEO speaks at forum"),           // possessive
        row('Malayan Banking Bhd names new chairman'),  // alias
        row('Maybanking app wins award'),               // NOT a whole word
        row('Maybank Foundation donates RM1m'),         // excluded
        row('马来亚银行宣布新计划'),                      // Chinese substring
        row('CIMB launches new card'),                  // competitor only
        row('Unrelated news about palm oil'),
    ];
    const r = analyze(rows, wl, { days: 7, now: NOW });
    assert.equal(r.mentions, 5);
    assert.deepEqual(r.latest.map((m) => m.title).sort(), ['Malayan Banking Bhd names new chairman', "Maybank's CEO speaks at forum", 'MAYBANK raises dividend', 'Maybank posts record profit', '马来亚银行宣布新计划'].sort());
    assert.equal(r.latest.find((m) => m.title.startsWith('MAYBANK')).matchedTerm, 'MAYBANK', 'shows what matched');
    const voice = Object.fromEntries(r.shareOfVoice.map((v) => [v.name, v]));
    assert.equal(voice['This client'].mentions, 5);
    assert.equal(voice.CIMB.mentions, 1);
    assert.equal(voice['This client'].share, 83.3);
});

test('analyze: sentiment, net sentiment, daily series and top sources', async () => {
    const { analyze } = await load('functions/_lib/watchlist.js');
    const mk = (i, sentiment, source, ageDays) => ({ kind: 'news', id: 'r' + i, title: 'Maybank story ' + i, url: 'u', source, publishedAt: NOW - ageDays * 86400 - 60, sentiment });
    const rows = [mk(1, 'Positive', 'A', 0), mk(2, 'Positive', 'A', 0), mk(3, 'Negative', 'B', 1), mk(4, 'Neutral', 'A', 2), mk(5, null, 'B', 2)];
    const r = analyze(rows, { include: ['Maybank'], exclude: [], competitors: [] }, { days: 3, now: NOW });
    assert.deepEqual(r.sentiment, { Positive: 2, Neutral: 1, Negative: 1, Untagged: 1 });
    assert.equal(r.tagged, 4);
    assert.equal(r.netSentiment, 25, '(2 positive - 1 negative) / 4 tagged');
    assert.equal(r.byDay.length, 3);
    assert.equal(r.byDay.reduce((s, d) => s + d.n, 0), 5);
    assert.deepEqual(r.topSources, [{ source: 'A', n: 3 }, { source: 'B', n: 2 }]);
    assert.equal(r.shareOfVoice.length, 1);

    const none = analyze([], { include: ['Maybank'], exclude: [], competitors: [] }, { days: 3, now: NOW });
    assert.equal(none.mentions, 0);
    assert.equal(none.netSentiment, null, 'no data is not zero');
    assert.equal(none.shareOfVoice[0].share, null);
});

test('API: save a watchlist, see matches straight away, preview before saving', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Agency A' });
    seed(env, [
        { title: 'Maybank posts record profit', sentiment: 'Positive', source: 'The Edge' },
        { title: 'CIMB and Maybank compete on cards', sentiment: 'Neutral', source: 'FMT' },
        { title: 'Maybank Foundation gives scholarships', sentiment: 'Positive' },
        { title: 'Palm oil prices fall', sentiment: 'Negative' },
        { title: 'Maybank old story', at: NOW - 40 * 86400, sentiment: 'Positive' },
    ]);
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') });

    const before = await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id });
    assert.equal(before.status, 200);
    assert.equal(before.body.watchlist, null, 'no watchlist saved yet');
    assert.ok(before.body.coverage, 'but the client name is searched anyway');

    const wl = { include: ['Maybank'], exclude: ['Maybank Foundation'], competitors: [{ name: 'CIMB' }] };
    const preview = await api(env, 'client-coverage', 'POST', { cookie: u.cookie, body: { watchlist: wl, days: 30 } });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.coverage.mentions, 2, 'the 40-day-old story is outside the window');
    assert.equal(preview.body.coverage.latest.length <= 12, true);

    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + c.body.id, body: { watchlist: wl } })).status, 200);
    const live = (await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id + '&days=30' })).body;
    assert.equal(live.coverage.mentions, 2);
    assert.equal(live.coverage.netSentiment, 50);
    assert.equal(live.coverage.shareOfVoice.find((v) => v.name === 'CIMB').mentions, 1);
    assert.deepEqual(live.watchlist.include, ['Maybank']);

    const wide = (await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id + '&days=90' })).body;
    assert.equal(wide.coverage.mentions, 3, 'a wider window finds the older story');
    assert.equal((await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id + '&days=999999' })).body.days, 36500, 'window is capped at all time');

    const listed = (await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients[0];
    assert.deepEqual(listed.watchlist.exclude, ['Maybank Foundation']);

    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + c.body.id, body: { watchlist: null } })).status, 200);
    assert.equal((await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: '?clientId=' + c.body.id })).body.watchlist, null, 'cleared');
});

test('API: validation, isolation, members, and special characters', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    seed(env, [{ title: 'Sales up 100% at Maybank' }, { title: 'Under_score story at Maybank' }, { title: 'Sales up 1000 at Maybank' }]);
    const c = await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Client') });
    const patch = (cookie, body, id = c.body.id) => api(env, 'clients', 'PATCH', { cookie, qs: '?id=' + id, body });

    assert.equal((await patch(a.cookie, { watchlist: { include: [] } })).status, 400);
    assert.equal((await patch(a.cookie, { watchlist: { include: ['x'] } })).status, 400);
    assert.equal((await api(env, 'client-coverage', 'POST', { cookie: a.cookie, body: { watchlist: {} } })).status, 400);
    assert.equal((await api(env, 'client-coverage', 'GET', { cookie: a.cookie })).status, 400, 'clientId is required');
    assert.equal((await api(env, 'client-coverage', 'GET')).status, 401);

    // Another organisation cannot read or change this client's watchlist or coverage.
    assert.equal((await patch(b.cookie, { watchlist: { include: ['Maybank'] } })).status, 404);
    assert.equal((await api(env, 'client-coverage', 'GET', { cookie: b.cookie, qs: '?clientId=' + c.body.id })).status, 404);

    // % and _ are literal characters, not wildcards.
    const pct = await api(env, 'client-coverage', 'POST', { cookie: a.cookie, body: { watchlist: { include: ['100%'] } } });
    assert.equal(pct.body.coverage.mentions, 1, '"100%" matches only the headline containing it (a % wildcard would also hit "1000")');
    assert.equal(pct.body.coverage.latest[0].title, 'Sales up 100% at Maybank');
    const us = await api(env, 'client-coverage', 'POST', { cookie: a.cookie, body: { watchlist: { include: ['Under_score'] } } });
    assert.equal(us.body.coverage.mentions, 1);

    // Members can set watchlists too.
    const inv = await api(env, 'team', 'POST', { cookie: a.cookie, body: { email: 'mia@example.com' } });
    const member = await api(env, 'auth/accept-invite', 'POST', { body: { token: tokenFromLink(inv.body.link, 'invite'), name: 'Mia', password: 'member-password-1' } });
    assert.equal((await patch(member.cookie, { watchlist: { include: ['Maybank'] } })).status, 200);
    assert.equal((await api(env, 'client-coverage', 'GET', { cookie: member.cookie, qs: '?clientId=' + c.body.id })).body.coverage.mentions, 3);
});

test('API: social posts count as mentions alongside news', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    seed(env, [{ title: 'Maybank news headline' }]);
    env.sql.prepare('INSERT INTO social_posts (id,channel,text,url,label,published_at,fetched_at,score,sentiment,classified) VALUES (?,?,?,?,?,?,?,?,?,1)')
        .run('s1', 'reddit', 'Anyone tried the new Maybank app?', 'https://reddit.com/x', 'r/malaysia', NOW - 600, NOW, 5, 'Neutral');
    const r = await api(env, 'client-coverage', 'POST', { cookie: u.cookie, body: { watchlist: { include: ['Maybank'] } } });
    assert.equal(r.body.coverage.mentions, 2);
    assert.equal(r.body.coverage.news, 1);
    assert.equal(r.body.coverage.social, 1);
    assert.equal(r.body.coverage.latest[0].source, 'r/malaysia');
});
