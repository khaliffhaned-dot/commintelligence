import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, site, load } from './helpers.js';

const DAY = 86400;
const NOW = Math.floor(Date.now() / 1000);
const ymd = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
const at = (daysAgo, hour = 12) => Math.floor(Date.parse(ymd(NOW - daysAgo * DAY) + 'T00:00:00Z') / 1000) + hour * 3600;

let n = 0;
const seed = (env, rows) => {
    const ins = env.sql.prepare('INSERT INTO items (id,title,url,source,published_at,fetched_at,query,classified,sentiment) VALUES (?,?,?,?,?,?,?,?,?)');
    env.sql.exec('BEGIN');
    for (const r of rows) { n++; ins.run('r' + n, r.title, 'https://news.my/' + n, r.source || 'The Edge', r.at, NOW, 'f', 1, r.sentiment ?? null); }
    env.sql.exec('COMMIT');
};
async function setup() {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Range Agency' });
    const id = (await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Maybank') })).body.id;
    const get = (qs) => api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: `?clientId=${id}${qs}` });
    return { env, u, id, get };
}

test('coverage: any custom dates work, the end day is included, and only stories inside the dates are counted', async () => {
    const { env, get } = await setup();
    seed(env, [
        { title: 'Maybank three years ago', at: at(1100) },
        { title: 'Maybank two years ago A', at: at(730) },
        { title: 'Maybank two years ago B', at: at(729) },
        { title: 'Maybank last month', at: at(30) },
        { title: 'Maybank today', at: at(0, 1) },
        { title: 'Unrelated palm oil story', at: at(729) },
    ]);
    const two = await get(`&from=${ymd(at(730))}&to=${ymd(at(729))}`);
    assert.equal(two.status, 200);
    assert.equal(two.body.coverage.mentions, 2, 'both days, nothing else');
    assert.deepEqual(two.body.range, { from: ymd(at(730)), to: ymd(at(729)), custom: true });
    assert.equal(two.body.days, 2);

    const single = await get(`&from=${ymd(at(730))}&to=${ymd(at(730))}`);
    assert.equal(single.body.coverage.mentions, 1, 'a single day is a valid period');
    assert.equal(single.body.coverage.byDay.length, 1);

    const old = await get(`&from=${ymd(at(1100))}&to=${ymd(at(1100))}`);
    assert.equal(old.body.coverage.mentions, 1, 'three-year-old coverage is reachable by date');

    const none = await get(`&from=${ymd(at(500))}&to=${ymd(at(400))}`);
    assert.equal(none.body.coverage.mentions, 0, 'a period with nothing in it says so, it is not an error');

    const toToday = await get(`&from=${ymd(at(31))}`);
    assert.equal(toToday.body.coverage.mentions, 2, 'to defaults to today, so "last month" and "today" are both in');
    assert.equal(toToday.body.range.to, ymd(NOW));
});

test('coverage: the chart covers exactly the chosen dates, by day for short periods and by month for long ones', async () => {
    const { env, get } = await setup();
    seed(env, [{ title: 'Maybank a', at: at(40) }, { title: 'Maybank b', at: at(10) }, { title: 'Maybank old', at: at(800) }]);
    const short = (await get(`&from=${ymd(at(45))}&to=${ymd(at(5))}`)).body.coverage;
    assert.equal(short.granularity, 'day');
    assert.equal(short.byDay.length, 41, '45 days ago to 5 days ago is 41 days, both ends included');
    assert.equal(short.byDay[0].day, ymd(at(45)));
    assert.equal(short.byDay[short.byDay.length - 1].day, ymd(at(5)));
    assert.equal(short.byDay.reduce((s, d) => s + d.n, 0), 2);

    const long = (await get(`&from=${ymd(at(900))}&to=${ymd(NOW)}`)).body.coverage;
    assert.equal(long.granularity, 'month');
    assert.equal(long.byDay[0].day, ymd(at(900)).slice(0, 7), 'starts at the chosen month, not at the first mention');
    assert.equal(long.byDay[long.byDay.length - 1].day, ymd(NOW).slice(0, 7));
    assert.equal(long.byDay.reduce((s, d) => s + d.n, 0), 3);
});

test('coverage: bad dates are refused with a clear message', async () => {
    const { get } = await setup();
    const tomorrow = ymd(NOW + DAY);
    for (const [qs, re] of [
        ['&from=yesterday', /valid start date/], ['&from=2024-13-40', /valid start date/], ['&from=2024-02-30', /valid start date/],
        [`&from=2024-01-01&to=not-a-date`, /valid end date/], ['&from=1999-12-31', /before 2000-01-01/],
        [`&from=2024-01-01&to=${tomorrow}`, /future/], ['&from=2024-05-02&to=2024-05-01', /on or before/],
        ['&to=2024-05-01', /valid start date/],
    ]) {
        const r = await get(qs);
        assert.equal(r.status, 400, qs);
        assert.match(r.body.error, re, qs);
    }
    assert.equal((await get('&days=7')).status, 200, 'presets still work');
    assert.equal((await get('&days=36500')).status, 200, 'and so does all time');
});

test('coverage: every mention in the period can be listed, a page at a time, newest first, with the true total', async () => {
    const { env, get } = await setup();
    seed(env, Array.from({ length: 60 }, (_, i) => ({ title: `Maybank story ${i}`, at: at(200 - i, 8) })));
    seed(env, [{ title: 'Maybank outside the dates', at: at(500) }]);
    const range = `&from=${ymd(at(200))}&to=${ymd(at(141))}`;
    const cov = (await get(range)).body.coverage;
    assert.equal(cov.mentions, 60);
    assert.equal(cov.latest.length, 50, 'the summary shows the newest 50 ...');

    const p1 = (await get(`${range}&list=1&limit=25`)).body;
    assert.equal(p1.total, 60, '... and the list knows the real total');
    assert.equal(p1.items.length, 25);
    assert.equal(p1.items[0].title, 'Maybank story 59', 'newest first');
    const p3 = (await get(`${range}&list=1&limit=25&offset=50`)).body;
    assert.equal(p3.items.length, 10, 'the last page holds the remainder, including the oldest in the period');
    assert.equal(p3.items[p3.items.length - 1].title, 'Maybank story 0');
    const all = [];
    for (let off = 0; off < 60; off += 25) all.push(...(await get(`${range}&list=1&limit=25&offset=${off}`)).body.items.map((i) => i.title));
    assert.equal(new Set(all).size, 60, 'paging neither repeats nor skips');
    assert.ok(!all.includes('Maybank outside the dates'));
    assert.equal((await get(`${range}&list=1&limit=9999`)).body.limit, 100, 'page size is capped');
});

test('coverage: when a period holds more stories than one request examines it says so, and a narrower period still reaches the older ones', async () => {
    const { env, u, get } = await setup();
    const { fetchCandidates } = await load('functions/_lib/watchlist.js');
    // 5,100 recent matches fill the examined window; three much older ones sit behind them.
    seed(env, Array.from({ length: 5100 }, (_, i) => ({ title: `Maybank recent ${i}`, at: NOW - 3600 - i })));
    seed(env, [{ title: 'Maybank archive 1', at: at(900) }, { title: 'Maybank archive 2', at: at(899) }, { title: 'Maybank archive 3', at: at(898) }]);

    const all = (await get('&days=36500')).body.coverage;
    assert.equal(all.truncated, true, 'the whole period cannot be examined in one go, and the screen is told');
    assert.ok(all.coveredFrom > at(890), 'coveredFrom says how far back the examination reached');
    assert.equal(all.latest.some((m) => m.title.includes('archive')), false, 'the older stories are not in this partial view');

    const narrow = (await get(`&from=${ymd(at(901))}&to=${ymd(at(897))}`)).body.coverage;
    assert.equal(narrow.truncated, false);
    assert.equal(narrow.mentions, 3, 'choosing the older dates shows every one of them');
    assert.deepEqual(narrow.latest.map((m) => m.title).sort(), ['Maybank archive 1', 'Maybank archive 2', 'Maybank archive 3']);

    const small = await fetchCandidates(env.DB, { include: ['Maybank archive'], exclude: [], competitors: [] }, at(1000), u.org.id);
    assert.equal(small.truncated, false, 'a small result is never flagged');
});

test('coverage: social posts are included in custom periods too', async () => {
    const { env, get } = await setup();
    env.sql.prepare("INSERT INTO social_posts (id, channel, text, url, label, published_at, fetched_at, classified) VALUES ('s1','reddit','Maybank outage thread','https://r/1','r/malaysia',?,?,1)").run(at(20), NOW);
    seed(env, [{ title: 'Maybank news', at: at(20) }]);
    const c = (await get(`&from=${ymd(at(21))}&to=${ymd(at(19))}`)).body.coverage;
    assert.deepEqual([c.news, c.social, c.mentions], [1, 1, 2]);
});
