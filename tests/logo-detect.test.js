import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { extractLogoCandidates, fetchLogo, MAX_LOGO_BYTES } from '../functions/_lib/site.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const reply = (type, body = PNG, status = 200, headers = {}) => new Response(body, { status, headers: { 'Content-Type': type, ...headers } });

test('logo candidates: the logo named in structured data first, then touch icons and icons largest first; never SVG or ICO; always absolute public addresses', () => {
    const html = `<head>
      <link rel="icon" href="/favicon.ico"><link rel="icon" type="image/png" sizes="32x32" href="/i32.png">
      <link rel="apple-touch-icon" sizes="180x180" href="/t180.png"><link rel="apple-touch-icon" sizes="57x57" href="/t57.png">
      <link rel="shortcut icon" href="/logo.svg">
      <script type="application/ld+json">{"@type":"Organization","logo":{"@type":"ImageObject","url":"https://cdn.example.my/brand.png"}}</script></head>`;
    const c = extractLogoCandidates(html, 'https://www.example.my/about');
    assert.deepEqual(c, ['https://cdn.example.my/brand.png', 'https://www.example.my/t180.png', 'https://www.example.my/t57.png', 'https://www.example.my/i32.png', 'https://www.example.my/apple-touch-icon.png']);
    assert.deepEqual(extractLogoCandidates('<p>nothing</p>', 'https://a.my/'), ['https://a.my/apple-touch-icon.png'], 'the standard touch-icon address is always tried');
    assert.ok(!extractLogoCandidates('<link rel="icon" href="javascript:alert(1)">', 'https://a.my/').some((u) => u.startsWith('javascript')));
});

test('fetching the logo: takes the first usable image as a data URL, skips wrong types, oversized files and failures, and never touches an internal address', async () => {
    const seen = [];
    const fetchFn = async (url) => {
        seen.push(url);
        if (url.endsWith('/gone.png')) return reply('text/html', 'nope', 404);
        if (url.endsWith('/page.png')) return reply('text/html', '<html>');
        if (url.endsWith('/big.png')) return reply('image/png', new Uint8Array(MAX_LOGO_BYTES + 1));
        if (url.endsWith('/moved.png')) return new Response(null, { status: 302, headers: { Location: 'https://example.my/ok.png' } });
        return reply('image/png');
    };
    const logo = await fetchLogo(['https://example.my/gone.png', 'https://example.my/page.png', 'https://example.my/big.png', 'http://127.0.0.1/secret.png', 'https://example.my/moved.png'], fetchFn);
    assert.match(logo, /^data:image\/png;base64,iVBORw0KGgo/);
    assert.ok(!seen.some((u) => u.includes('127.0.0.1')), 'an internal address is never fetched');
    assert.ok(seen.includes('https://example.my/ok.png'), 'a redirect to a public address is followed');
    assert.equal(await fetchLogo(['https://example.my/gone.png'], fetchFn), null);
    assert.equal(await fetchLogo(['https://example.my/x.png'], async () => { throw new Error('network down'); }), null, 'a failure is never thrown');
    assert.equal(await fetchLogo(['http://localhost/a.png', 'https://10.0.0.5/a.png'], fetchFn), null);
});

test('the add-client form fills the logo from the website and the sign-up form never prefills the organisation', () => {
    const app = read('../index.tsx');
    assert.match(app, /if \(d\.logo && \/\^data:image\\\/\/\.test\(d\.logo\)\) applyDetectedLogo\(/);
    assert.match(app, /if \(prefix !== 'add-client' \|\| appState\.modalLogoDataUrl\) return;/, 'a logo the person already chose is kept');
    assert.match(app, /field\('auth-org', 'Organisation', 'autocomplete="off" placeholder=/);
    assert.doesNotMatch(app, /field\('auth-org'[^)]*autocomplete="organization"/);
    assert.match(read('../functions/api/client-detect.js'), /logo: await logoFor\(site\.url, d\.logo\)/, 'the site logo first, then the favicon service');
});
