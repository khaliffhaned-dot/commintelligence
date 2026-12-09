import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

test('Accept negotiation: only an explicit text/markdown preference switches the format', async () => {
    const { prefersMarkdown, parseAccept } = await load('functions/_lib/negotiate.js');
    const yes = ['text/markdown', 'text/markdown; charset=utf-8', 'TEXT/MARKDOWN', 'text/markdown, text/html;q=0.8', 'text/markdown;q=0.9, text/html;q=0.5, */*;q=0.1',
        'text/markdown, text/html', 'text/markdown, */*;q=0.5'];
    const no = [
        '', null, undefined, '*/*', 'text/*', 'application/json',
        'text/html', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', // a browser
        'text/html, text/markdown;q=0.5', 'text/markdown;q=0', 'text/markdown;q=0, text/html',
        'text/markdown;q=0.5, text/html',
    ];
    for (const a of yes) assert.equal(prefersMarkdown(a), true, 'should prefer markdown: ' + a);
    for (const a of no) assert.equal(prefersMarkdown(a), false, 'should stay HTML: ' + a);
    assert.deepEqual(parseAccept('text/markdown;q=0.9, text/html'), { 'text/markdown': 0.9, 'text/html': 1 });
    assert.equal(parseAccept('text/markdown;q=banana')['text/markdown'], 1, 'a malformed q is treated as 1, never throws');
});

/** Runs the middleware against a fake Pages environment. Static assets come from public/ and dist is not needed. */
async function call(pathname, { accept, method = 'GET' } = {}) {
    const { onRequest } = await load('functions/_middleware.js');
    const calls = { next: 0, assets: [] };
    const html = new Response('<!doctype html><title>page</title>', { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY' } });
    const request = new Request('https://peranti.app' + pathname, { method, headers: accept === undefined ? {} : { Accept: accept } });
    const env = { ASSETS: { fetch: async (u) => {
        calls.assets.push(new URL(u).pathname);
        const f = path.join(root, 'public', new URL(u).pathname);
        return fs.existsSync(f) ? new Response(fs.readFileSync(f, 'utf8')) : new Response('nope', { status: 404 });
    } } };
    const res = await onRequest({ request, env, next: async () => { calls.next++; return html.clone(); } });
    return { res, calls, body: method === 'HEAD' ? '' : await res.text() };
}

test('middleware: Markdown for agents, HTML for browsers, with Vary and sane headers', async () => {
    for (const p of ['/', '/privacy', '/terms', '/privacy.html', '/terms.html']) {
        const md = await call(p, { accept: 'text/markdown' });
        assert.equal(md.res.status, 200, p);
        assert.equal(md.res.headers.get('Content-Type'), 'text/markdown; charset=utf-8', p);
        assert.equal(md.res.headers.get('Vary'), 'Accept', p);
        assert.ok(Number(md.res.headers.get('x-markdown-tokens')) > 100, 'token estimate on ' + p);
        assert.match(md.body, /^#{1,2} \S/m, 'it is Markdown: ' + p);
        assert.ok(!/<(div|span|script|svg|button)\b/i.test(md.body), 'no HTML left in ' + p);
        assert.equal(md.calls.next, 0, 'the HTML page is not even fetched');
        assert.equal(md.res.headers.get('Content-Signal'), 'ai-train=no, search=yes, ai-input=yes');
    }

    const browser = await call('/', { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' });
    assert.equal(browser.res.headers.get('Content-Type'), 'text/html; charset=utf-8', 'browsers still get HTML');
    assert.equal(browser.res.headers.get('X-Frame-Options'), 'DENY', 'and keep the headers the static host set');
    assert.equal(browser.res.headers.get('Vary'), 'Accept', 'HTML answers also vary on Accept, so a cache cannot hand Markdown to a browser');
    assert.equal((await call('/', {})).res.headers.get('Content-Type'), 'text/html; charset=utf-8', 'no Accept header: HTML');
    assert.equal((await call('/', { accept: '*/*' })).res.headers.get('Content-Type'), 'text/html; charset=utf-8', 'curl default: HTML');

    const head = await call('/', { accept: 'text/markdown', method: 'HEAD' });
    assert.equal(head.res.status, 200);
    assert.equal(head.res.headers.get('Content-Type'), 'text/markdown; charset=utf-8');
    assert.equal(head.body, '', 'HEAD has no body');

    // anything that is not one of the public pages, and any write, is left alone
    for (const [p, opts] of [['/api/auth/me', { accept: 'text/markdown' }], ['/assets/app.js', { accept: 'text/markdown' }], ['/', { accept: 'text/markdown', method: 'POST' }]]) {
        const r = await call(p, opts);
        assert.equal(r.calls.next, 1, p + ' passes straight through');
        assert.equal(r.res.headers.get('Content-Type'), 'text/html; charset=utf-8');
    }
});

test('middleware: if the Markdown file is missing it falls back to the HTML page', async () => {
    const { onRequest } = await load('functions/_middleware.js');
    let nextCalled = 0;
    const res = await onRequest({
        request: new Request('https://peranti.app/', { headers: { Accept: 'text/markdown' } }),
        env: { ASSETS: { fetch: async () => new Response('missing', { status: 404 }) } },
        next: async () => { nextCalled++; return new Response('<html>ok</html>', { headers: { 'Content-Type': 'text/html' } }); },
    });
    assert.equal(nextCalled, 1);
    assert.equal(res.headers.get('Content-Type'), 'text/html');
});

test('converter: keeps the content, drops the chrome', async () => {
    const { htmlToMarkdown, decodeEntities } = await load('scripts/html-to-markdown.mjs');
    const md = htmlToMarkdown(`<html><head><title>T</title><style>.a{}</style></head><body>
        <nav><a href="/x">Menu</a></nav><button>Click</button>
        <main><h1>Hello <span>world</span></h1><p>One <strong>bold</strong> and <em>soft</em> &amp; <a href="/about">a link</a>.</p>
        <a href="#top">jump</a><svg><text>icon</text></svg>
        <ul><li>First</li><li>Second <a href="https://example.com/z">z</a></li></ul>
        <ol><li>One</li><li>Two</li></ol>
        <table><tr><th>A</th><th>B | C</th></tr><tr><td>1</td><td>2</td></tr></table>
        <div class="hidden">secret panel</div><div id="app-container"><p>app shell</p></div><div class="modal-overlay"><p>dialog</p></div>
        <script>alert(1)</script></main></body></html>`, { baseUrl: 'https://peranti.app/page' });
    assert.match(md, /^# Hello world$/m);
    assert.match(md, /One \*\*bold\*\* and \*soft\* & \[a link\]\(https:\/\/peranti\.app\/about\)\./, 'inline marks, entity and absolute link');
    assert.match(md, /^- First\n- Second \[z\]\(https:\/\/example\.com\/z\)$/m);
    assert.match(md, /^1\. One\n2\. Two$/m);
    assert.match(md, /^\| A \| B \\\| C \|\n\| --- \| --- \|\n\| 1 \| 2 \|$/m, 'tables, with the header separator and an escaped pipe');
    for (const gone of ['Menu', 'Click', 'jump', 'icon', 'secret panel', 'app shell', 'dialog', 'alert(1)', 'color']) assert.ok(!md.includes(gone), 'dropped: ' + gone);
    assert.equal(decodeEntities('&#8212; &#x41; &mdash; &copy; &bogus;'), '— A — © &bogus;');
});

test('the committed Markdown files are up to date with the HTML pages, and match what an agent should see', async () => {
    const { PAGES, renderPage } = await load('scripts/build-markdown.mjs');
    for (const [file, name, canonical] of PAGES) {
        assert.equal(read('public/md/' + name), renderPage(file, canonical), `public/md/${name} is stale: run "npm run build:md" and commit it`);
    }
    const home = read('public/md/index.md');
    assert.match(home, /^# Turn public conversation into proof and verify your work’s real impact/m, 'the real headline is there');
    assert.ok(home.includes('Source: https://prvail.my/'));
    assert.ok(!/Sign in|Open the dashboard/.test(home.replace('Sign in to open the dashboard.', '')), 'buttons are not content');
    assert.ok(read('public/md/privacy.md').includes('| Data | Why |'), 'the privacy table survives');
});

test('_routes.json sends the pages, the API and the webhook to the function, and nothing else', () => {
    const r = JSON.parse(read('public/_routes.json'));
    assert.equal(r.version, 1);
    assert.deepEqual([...r.include].sort(), ['/', '/api/*', '/n/*', '/privacy', '/privacy.html', '/r/*', '/terms','/terms.html', '/webhooks/*']);
});
