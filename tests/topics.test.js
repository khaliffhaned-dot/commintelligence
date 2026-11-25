import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, load } from './helpers.js';

const { extractTopics } = await load('functions/_lib/topics.js');
const row = (title, sentiment = 'Neutral', classified = 1) => ({ title, sentiment, classified });

test('recurring words are counted once per headline, and common words and "Malaysia" are left out', () => {
    const rows = [
        row('Ringgit steadies as exports rise in Malaysia'),
        row('The ringgit and the dollar: what to watch'),
        row('Exports rise, says Bank Negara'),
        row('Malaysia says it will review the rules'),
    ];
    const t = extractTopics(rows);
    const byTerm = Object.fromEntries(t.map((x) => [x.term.toLowerCase(), x.n]));
    assert.equal(byTerm.ringgit, 2);
    assert.equal(byTerm['exports rise'], 2, 'the phrase carries the count of its words');
    assert.equal(byTerm.exports, undefined, 'so the single word gives way');
    for (const skipped of ['the', 'and', 'malaysia', 'says', 'will', 'what']) assert.equal(byTerm[skipped], undefined, skipped);
    assert.ok(!t.some((x) => x.n < 2), 'a term needs at least two headlines');
});

test('a two-word phrase replaces its single words when it carries most of their count; Malay common words are skipped', () => {
    const rows = [
        row('Green Hydrogen holds the rate'), row('Green Hydrogen keeps the rate steady'), row('Green Hydrogen signals no change'),
        row('Kerajaan akan umum bantuan baharu'), row('Kerajaan umum bantuan tunai'),
    ];
    const terms = extractTopics(rows).map((x) => x.term);
    assert.ok(terms.includes('Green Hydrogen'));
    assert.ok(!terms.includes('Green') && !terms.includes('Hydrogen'), 'the single words give way to the phrase');
    assert.ok(terms.includes('Kerajaan') || terms.includes('Kerajaan Umum') || terms.includes('Umum Bantuan'));
    assert.ok(!terms.some((t) => ['Akan', 'Baharu'].includes(t)), 'Malay common words are skipped');
});

test('each term carries the average tone of its tagged headlines, and none is claimed from fewer than three', () => {
    const bad = (t) => row(t, 'Negative'), good = (t) => row(t, 'Positive');
    const rows = [bad('Data breach at retailer'), bad('Data breach probe widens'), bad('Data breach fine looms'), good('Retailer posts record profit'), good('Retailer profit beats forecast'), good('Tariff talks resume'), bad('Tariff talks stall')];
    const t = Object.fromEntries(extractTopics(rows).map((x) => [x.term.toLowerCase(), x]));
    assert.equal(t['data breach'].net, -1);
    assert.equal(t.retailer.n, 3);
    assert.equal(t.retailer.net, 0.33, 'two positive and one negative of three tagged');
    assert.equal(t['tariff talks'].net, null, 'two tagged headlines are too few to claim a tone');
    const untagged = extractTopics([row('Landslide hits village', null, 0), row('Landslide worsens near village', null, 0), row('Landslide eases', null, 0)]);
    assert.equal(untagged.find((x) => x.term === 'Landslide').net, null, 'untagged headlines give no tone');
});

test('acronyms keep their capitals, and the list is capped', () => {
    const rows = Array.from({ length: 60 }, (_, i) => row(`EPF withdrawal ${'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' ')[i % 24]}x${i % 24} update`));
    const t = extractTopics(rows);
    assert.ok(t.length <= 24);
    assert.ok(t.some((x) => /EPF/.test(x.term)));
    assert.deepEqual(extractTopics([]), []);
});

test('the route counts the last day of stored headlines, ignores older ones, and answers a signed-in user', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const now = Math.floor(Date.now() / 1000);
    const put = env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, sentiment, classified) VALUES (?,?,?,?,?,?,?,?)');
    ['Petronas posts profit', 'Petronas expands output', 'Petronas names new chief'].forEach((t, i) => put.run('n' + i, t, 'https://example.com/' + i, 'The Star', now - 3600, now, 'Positive', 1));
    ['Old story about harimau', 'Another old harimau story'].forEach((t, i) => put.run('o' + i, t, 'https://example.com/o' + i, 'The Star', now - 5 * 86400, now, 'Neutral', 1));
    const r = await api(env, 'topics', 'GET', { cookie: u.cookie });
    assert.equal(r.status, 200);
    assert.equal(r.body.articles, 3);
    assert.equal(r.body.topics[0].term, 'Petronas');
    assert.equal(r.body.topics[0].n, 3);
    assert.equal(r.body.topics[0].net, 1);
    assert.ok(!r.body.topics.some((x) => /harimau/i.test(x.term)), 'older headlines are not counted');
    assert.equal((await api(env, 'topics', 'GET')).status, 401, 'sign-in is required');
});
