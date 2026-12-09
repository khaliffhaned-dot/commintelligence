import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, site } from './helpers.js';
import { extractOrganisation, decode } from '../functions/_lib/site.js';
import { termQuality, termReport, analyze } from '../functions/_lib/watchlist.js';

const NOW = Math.floor(Date.now() / 1000);
const row = (title, mins = 5) => ({ kind: 'news', id: title, title, url: 'https://x/' + encodeURIComponent(title), source: 'Bernama', publishedAt: NOW - mins * 60, sentiment: 'Neutral' });

// ---- The extractor must not seed a watchlist with page boilerplate (a real client came back with all three of these) ----

test('decode: numeric and named entities become characters; unknown ones are left alone', () => {
    assert.equal(decode('A &#8211; B'), 'A – B');
    assert.equal(decode('It&#x2019;s &amp; &ndash; &copy;'), 'It’s & – ©');
    assert.equal(decode('&bogus; &#0; &#99999999;'), '&bogus; &#0; &#99999999;', 'nothing is guessed at');
});

const PAGE = `<html><head><title>PRactitioners Malaysia &#8211; Official Website</title></head>
<body><h1>Welcome</h1><footer>&copy; 2026 Malaysia Practitioners All Right Reserved</footer></body></html>`;

test('organisation: the footer, the "&#8211; Official Website" suffix and a lone generic word never become names', () => {
    const o = extractOrganisation(PAGE, 'https://practitioners.my/');
    const all = [o.name, o.legalName, ...o.aliases].filter(Boolean);
    for (const n of all) {
        assert.doesNotMatch(n, /rights?\s+reserved/i, `boilerplate leaked: ${n}`);
        assert.doesNotMatch(n, /&#?\w+;/, `undecoded entity: ${n}`);
        assert.doesNotMatch(n, /official\s+website/i, `title suffix leaked: ${n}`);
    }
    assert.ok(!all.some((n) => n.toLowerCase() === 'practitioners'), 'the bare domain word is not an alias');
    assert.ok(all.some((n) => /pr.?actitioners malaysia/i.test(n)), 'the real name is still found');
});

test('organisation: a domain alias may respell the brand, but never be a fragment of it', () => {
    const o = extractOrganisation('<html><head><title>Public Bank</title></head></html>', 'https://www.publicbank.com.my/');
    assert.ok(o.name);
    const spelled = extractOrganisation('<html><head><title>Public Bank Group</title></head></html>', 'https://www.public.com.my/');
    assert.ok(!spelled.aliases.some((a) => a.toLowerCase() === 'public'), '"Public" alone would match everything');
});

// ---- Term diagnostics ----

test('termQuality: footer text and fragments of a fuller name are flagged; real names are not', () => {
    assert.equal(termQuality('Malaysia Practitioners All Right Reserved').kind, 'boilerplate');
    assert.equal(termQuality('PRactitioners Malaysia &#8211; Official Website').kind, 'boilerplate');
    assert.equal(termQuality('© 2026 Acme').kind, 'boilerplate');
    const all = ['PRactitioners Malaysia', 'Practitioners'];
    assert.equal(termQuality('Practitioners', all).kind, 'broad', 'a word that also sits in the fuller name');
    assert.equal(termQuality('PRactitioners Malaysia', all), null);
    assert.equal(termQuality('Maybank', ['Maybank', 'Malayan Banking']), null, 'an unrelated one-word brand is fine');
    assert.equal(termQuality('Practitioners', ['Practitioners']), null, 'alone, it is the person\'s own choice');
});

test('termReport: counts matches per term, marks stored vs automatic, and shows a dead term as zero', () => {
    const mentions = [row('Maybank raises rates'), row('Malayan Banking posts profit'), row('Maybank and CIMB merge')];
    const rep = termReport(mentions, ['Maybank', 'Malayan Banking', 'Maybank Foundation'], ['Maybank', 'Malayan Banking']);
    assert.deepEqual(rep.map((r) => [r.term, r.mentions, r.stored]), [['Maybank', 2, true], ['Malayan Banking', 1, true], ['Maybank Foundation', 0, false]]);
});

test('analyze: reports the terms, and an empty result still explains itself term by term', () => {
    const wl = { include: ['PRactitioners Malaysia', 'Practitioners', 'Malaysia Practitioners All Right Reserved'], exclude: [], competitors: [] };
    const out = analyze([row('Unrelated headline'), row('Another story')], wl, { days: 30, now: NOW });
    assert.equal(out.mentions, 0);
    assert.equal(out.terms.length, 3);
    assert.ok(out.terms.every((t) => t.mentions === 0 && t.stored));
    assert.deepEqual(out.terms.map((t) => t.warning && t.warning.kind), [null, 'broad', 'boilerplate']);
});

test('API: client coverage returns the terms, flags the noisy ones, and does not count the client-name term as saved', async () => {
    const env = makeEnv();
    const u = await signUp(env, { orgName: 'Terms Agency' });
    const made = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Acme Holdings') });
    const id = made.body.client?.id || made.body.id;
    assert.ok(id, 'client created');
    const saved = await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: `?id=${id}`, body: { watchlist: { include: ['Acme', 'Acme All Rights Reserved'] } } });
    assert.equal(saved.status, 200);
    env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified, sentiment) VALUES (?,?,?,?,?,?,1,?)').run('a1', 'Acme Holdings wins award', 'https://n/a1', 'NST', NOW - 3600, NOW, 'Positive');

    const r = (await api(env, 'client-coverage', 'GET', { cookie: u.cookie, qs: `?clientId=${id}&days=30` })).body;
    const byTerm = Object.fromEntries(r.coverage.terms.map((t) => [t.term, t]));
    assert.equal(byTerm['Acme'].mentions, 1);
    assert.equal(byTerm['Acme'].stored, true);
    assert.equal(byTerm['Acme All Rights Reserved'].warning.kind, 'boilerplate');
    assert.equal(byTerm['Acme Holdings'].stored, false, 'added automatically from the client name, not something the person saved');
});

test('page names: the full official names in the footer and body are found, in English and Bahasa Malaysia, without the words around them', async () => {
    const { extractPageNames } = await import('../functions/_lib/site.js');
    const html = '<body><p>Join the Public Relations Practitioners Society of Malaysia today. SIGN UP NOW &amp; BECOME A PART OF OUR CAUSE REGISTER NOW</p>'
        + '<footer>PERSATUAN PENGAMAL PERHUBUNGAN AWAM MALAYSIA Menara Prima, B-06-15, Jalan PJU 1/39</footer></body>';
    const names = extractPageNames(html);
    assert.ok(names.includes('Public Relations Practitioners Society of Malaysia'), names.join(' | '));
    assert.ok(names.includes('Persatuan Pengamal Perhubungan Awam Malaysia'), names.join(' | '));
    assert.equal(names.some((n) => /^join|menara|register/i.test(n)), false);
    assert.deepEqual(extractPageNames('<p>Maybank is a bank. We love Society.</p>'), []);
});


test('detect on a full address: pasting or pausing on one starts the check, and saving waits for a check still running', async () => {
    const { readFileSync } = await import('node:fs');
    const app = readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    assert.equal((app.match(/autoOnFullUrl\(site,/g) || []).length, 2, 'the add form and the wizard both detect by themselves');
    assert.match(app, /await addSiteDetect\.whenDone\(\)/);
    assert.match(app, /await pendingWz\.catch/);
    const re = /^(https?:\/\/)?[^\s/?#:@]+\.[a-z]{2,}(\/\S*)?$/i;
    for (const ok of ['https://practitioners.my', 'www.maybank.com.my/about', 'tm.com.my']) assert.ok(re.test(ok), ok);
    for (const bad of ['practitioners', 'https://prac', 'maybank.c', 'two words.com']) assert.ok(!re.test(bad), bad);
});
