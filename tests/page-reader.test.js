import test from 'node:test';
import assert from 'node:assert/strict';
import { ingestPage, pageSources, readPage, robotsAllows } from '../functions/_lib/pagereader.js';
import { linksFrom } from '../functions/_lib/emailintake.js';
import { liveJobs } from '../cron-worker/src/live.js';
import { processJob, PermanentJobError } from '../cron-worker/src/queue.js';
import { makeEnv } from './helpers.js';

const PAGE = 'https://news.example.my/business';
const html = '<a href="/business/petronas-posts-higher-profit-this-quarter">Petronas posts higher profit this quarter on gas</a><a href="/about">About us</a><a href="https://other.example/x-long-headline-about-petronas-here">Petronas story on another site entirely</a><a href="/business/ringgit-steadies-after-rate-decision">Ringgit steadies after the rate decision</a><a href="/business/third-story-about-the-economy-today">Third story about the economy today</a>';

test('robots.txt: the longest matching rule wins, our own group beats the wildcard, and an empty file allows everything', () => {
    const txt = 'User-agent: *\nDisallow: /private\nAllow: /private/open\n\nUser-agent: PRVAiL-PageReader\nDisallow: /members';
    assert.equal(robotsAllows(txt, '/business'), true);
    assert.equal(robotsAllows(txt, '/members/x'), false, 'our own group applies');
    assert.equal(robotsAllows(txt, '/private/x'), true, 'our group has no rule for it, and the wildcard group is not used');
    assert.equal(robotsAllows('User-agent: *\nDisallow: /private\nAllow: /private/open', '/private/open/a'), true);
    assert.equal(robotsAllows('User-agent: *\nDisallow: /private', '/private/a'), false);
    assert.equal(robotsAllows('', '/anything'), true);
});

test('only https pages on the allow-list count', () => {
    assert.deepEqual(pageSources({ PAGE_SOURCES: 'https://a.my/x, http://b.my/y, nonsense' }), ['https://a.my/x']);
});

test('headline links are resolved against the page and kept to its own site', () => {
    const l = linksFrom({ html, base: PAGE, sameHost: 'news.example.my' });
    assert.deepEqual(l.map((x) => x.url), ['https://news.example.my/business/petronas-posts-higher-profit-this-quarter', 'https://news.example.my/business/ringgit-steadies-after-rate-decision', 'https://news.example.my/business/third-story-about-the-economy-today']);
});

test('a page off the list or disallowed by robots.txt is not read, and a block answer is respected', async () => {
    const env = makeEnv({}); env.PAGE_SOURCES = PAGE;
    const calls = [];
    const fetchFn = async (u) => { calls.push(u); return new Response(u.endsWith('/robots.txt') ? 'User-agent: *\nDisallow: /business' : html); };
    assert.deepEqual(await readPage(env, 'https://elsewhere.my/', { fetchFn }), { skipped: 'not on the allow-list' });
    assert.match((await readPage(env, PAGE, { fetchFn })).skipped, /robots/);
    assert.equal(calls.some((u) => u === PAGE), false, 'the page itself was never fetched');
    const env2 = makeEnv({}); env2.PAGE_SOURCES = PAGE;
    const blocked = async (u) => (u.endsWith('/robots.txt') ? new Response('') : new Response('Just a moment...', { status: 403 }));
    assert.match((await readPage(env2, PAGE, { fetchFn: blocked })).skipped, /asked not to be read/);
});

test('a page is read, and the browser is used only when the plain page holds too few headlines', async () => {
    const env = makeEnv({}); env.PAGE_SOURCES = PAGE;
    const fetchFn = async (u) => new Response(u.endsWith('/robots.txt') ? '' : html);
    const plain = await readPage(env, PAGE, { fetchFn });
    assert.equal(plain.rendered, false); assert.equal(plain.found, 3);
    let used = 0;
    const env2 = makeEnv({}); env2.PAGE_SOURCES = PAGE; env2.BROWSER = { quickAction: async () => { used++; return new Response(JSON.stringify({ result: html })); } };
    const thin = async (u) => new Response(u.endsWith('/robots.txt') ? '' : '<p>loading</p>');
    const r = await readPage(env2, PAGE, { fetchFn: thin });
    assert.equal(used, 1); assert.equal(r.rendered, true); assert.equal(r.found, 3);
});

test('the queue knows the page job, the minute trigger queues one per page every fifth minute, and a job without an address is refused', async () => {
    const env = makeEnv({}); env.PAGE_SOURCES = PAGE;
    assert.ok((await liveJobs(env, 10)).some((j) => j.body.type === 'page' && j.body.url === PAGE));
    assert.ok(!(await liveJobs(env, 11)).some((j) => j.body.type === 'page'));
    await assert.rejects(processJob(env, { type: 'page' }), PermanentJobError);
    assert.equal((await ingestPage(env, 'https://elsewhere.my/')).added, 0);
});
