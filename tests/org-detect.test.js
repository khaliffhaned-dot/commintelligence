import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp } from './helpers.js';
import { extractOrganisation, organisationFromDomain, domainLabel } from '../functions/_lib/site.js';

const page = (inner, head = '') => `<!doctype html><html><head>${head}</head><body>${inner}</body></html>`;

test('domainLabel: strips www and public suffixes, keeps the real label', () => {
    assert.equal(domainLabel('www.public-bank.com.my'), 'public-bank');
    assert.equal(domainLabel('maybank2u.com.my'), 'maybank2u');
    assert.equal(domainLabel('moh.gov.my'), 'moh');
    assert.equal(domainLabel('www2.example.co.uk'), 'example');
    assert.equal(domainLabel('petronas.com'), 'petronas');
});

test('organisation: structured data (JSON-LD) is the strongest clue, with the legal name kept aside', () => {
    const o = extractOrganisation(page('<footer>© 2024 Malayan Banking Berhad. All rights reserved.</footer>',
        '<title>Maybank Malaysia | Personal Banking</title><meta property="og:site_name" content="Maybank"><script type="application/ld+json">{"@type":"Organization","name":"Maybank","legalName":"Malayan Banking Berhad","alternateName":"Maybank2u"}</script>'),
        'https://www.maybank2u.com.my/');
    assert.equal(o.name, 'Maybank');
    assert.equal(o.legalName, 'Malayan Banking Berhad');
    assert.equal(o.source, 'structured data');
    assert.ok(o.confidence >= 90);
    assert.ok(!o.aliases.includes('Personal Banking'), 'a descriptive title fragment is not an alias');
});

test('organisation: a JavaScript-only page still yields a name from the domain', () => {
    const o = extractOrganisation(page('<div id="root"></div>', '<title>Home | Welcome</title>'), 'https://www.public-bank.com.my/');
    assert.equal(o.name, 'Public Bank', 'generic titles are ignored; the domain is used');
    assert.equal(o.source, 'domain name');
});

test('organisation: a page title is used when there is no structured data, and the descriptive half is dropped', () => {
    const o = extractOrganisation(page('<h1>Energy</h1>', '<title>Petronas - Energy &amp; Solutions | Home</title>'), 'https://www.petronas.com/');
    assert.equal(o.name, 'Petronas');
    assert.ok(!o.aliases.some((a) => /Energy/.test(a)), 'the "Energy & Solutions" half is not treated as another name for Petronas');
});

test('organisation: the copyright line names the company, and its legal form becomes the legal name', () => {
    const o = extractOrganisation(page('<p>Welcome</p><footer>Copyright 2023 Axiata Group Berhad | Privacy | Terms</footer>', '<title>Welcome</title>'), 'https://axiata.com/');
    assert.equal(o.name, 'Axiata', 'the short brand that matches the domain leads');
    assert.equal(o.legalName, 'Axiata Group Berhad');
});

test('organisation: a government ministry is recognised from its title', () => {
    const o = extractOrganisation(page('', '<title>Kementerian Kesihatan Malaysia - Official Website</title>'), 'https://www.moh.gov.my/');
    assert.equal(o.name, 'Kementerian Kesihatan Malaysia');
    assert.ok(!/official website/i.test(o.name), 'the "Official Website" suffix is stripped');
});

test('organisation: generic words and junk are never a name; a bad URL falls back cleanly', () => {
    for (const bad of ['Home', 'Welcome', 'Login', 'Page Not Found', '404 Error', 'Just a moment...']) {
        const o = extractOrganisation(page('', `<title>${bad}</title>`), 'https://acme-widgets.com/');
        assert.equal(o.name, 'Acme Widgets', bad + ' is ignored in favour of the domain');
    }
    assert.deepEqual(organisationFromDomain('not a url'), { name: '', legalName: null, aliases: [], source: 'none', confidence: 0 });
    assert.equal(organisationFromDomain('https://tm.com.my/').name, 'TM', 'a short domain becomes an acronym');
});

test('organisation: malformed structured data does not throw, the other clues still work', () => {
    const o = extractOrganisation(page('', '<title>Grab Malaysia</title><script type="application/ld+json">{ this is not json </script><meta property="og:site_name" content="Grab">'), 'https://www.grab.com/my/');
    assert.equal(o.name, 'Grab');
});

async function detectEnv(html) {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(html, { headers: { 'Content-Type': 'text/html' } });
    const ai = { run: async () => ({ response: { sector: 'Banking & Finance', confidence: 88, description: 'A bank.', names: ['Extra Name'] } }) };
    const env = makeEnv({ ai });
    const u = await signUp(env);
    return { env, u, restore: () => { globalThis.fetch = realFetch; } };
}

test('API /client-detect: returns the organisation and merges its names with the model\'s', async () => {
    const { env, u, restore } = await detectEnv(page('<footer>© 2024 Public Bank Berhad</footer>', '<title>Public Bank</title><meta property="og:site_name" content="Public Bank">'));
    try {
        const r = await api(env, 'client-detect', 'POST', { cookie: u.cookie, body: { url: 'https://www.pbebank.com/' } });
        assert.equal(r.status, 200);
        assert.equal(r.body.organisation.name, 'Public Bank');
        assert.equal(r.body.organisation.legalName, 'Public Bank Berhad');
        assert.equal(r.body.sector, 'Banking & Finance');
        assert.equal(r.body.names[0], 'Public Bank', 'the organisation name leads the watchlist suggestions');
        assert.ok(r.body.names.includes('Extra Name'), 'the model\'s names are included too');
        assert.ok(new Set(r.body.names).size === r.body.names.length, 'no duplicates');
    } finally { restore(); }
});

test('API /client-detect: even when the page cannot be read, the address alone gives an organisation and names', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('nope', { status: 404, headers: { 'Content-Type': 'text/html' } });
    try {
        const env = makeEnv({ ai: { run: async () => ({ response: {} }) } });
        const u = await signUp(env);
        const r = await api(env, 'client-detect', 'POST', { cookie: u.cookie, body: { url: 'https://www.celcomdigi.com/' } });
        assert.equal(r.status, 422, 'the fetch failed');
        assert.equal(r.body.organisation.name, 'Celcomdigi', 'but the domain still gives a name');
        assert.deepEqual(r.body.names, ['Celcomdigi']);
    } finally { globalThis.fetch = realFetch; }
});

// A client's site (here a shared host's firewall) refuses automatic readers outright, even for robots.txt. This is common, and it was the
// case behind "Could not check the website" in the Add Client dialog: the reply must still be readable JSON with a clear message and the
// name the address suggests. It must not be a 502/504, which a gateway or an intermediary may answer with a page of its own.
test('API /client-detect: a site that refuses automatic readers gives a readable 422 with the name from the address', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('<html><title> 403 Forbidden </title><body>Access to this resource on the server is denied!</body></html>', { status: 403, headers: { 'Content-Type': 'text/html' } });
    try {
        const env = makeEnv({ ai: { run: async () => ({ response: {} }) } });
        const u = await signUp(env);
        const r = await api(env, 'client-detect', 'POST', { cookie: u.cookie, body: { url: 'https://citaglobal.my' } });
        assert.equal(r.status, 422);
        assert.ok(![502, 504].includes(r.status), 'never a gateway status');
        assert.equal(r.body.code, 'forbidden');
        assert.match(r.body.error, /automatic reading/i, 'says what happened, in words');
        assert.equal(r.body.organisation.name, 'Citaglobal');
        assert.deepEqual(r.body.names, ['Citaglobal']);
    } finally { globalThis.fetch = realFetch; }
});

test('API /client-detect: without the AI binding, the organisation still comes back from the domain', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const r = await api(env, 'client-detect', 'POST', { cookie: u.cookie, body: { url: 'https://www.airasia.com/' } });
    assert.equal(r.status, 503);
    assert.equal(r.body.organisation.name, 'Airasia');
});
