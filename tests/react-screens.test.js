import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

// The React screens, drawn on the server so no browser is needed. Each is bundled once with React left external.
async function load(file) {
    const dir = path.resolve('node_modules/.cache/react-screens'); fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, path.basename(file) + '.mjs');
    await build({ entryPoints: [file], bundle: true, format: 'esm', platform: 'node', outfile: out, jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime'], logLevel: 'silent' });
    return import(pathToFileURL(out).href + '?t=' + Date.now());
}
const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');
const html = (C, props) => renderToStaticMarkup(React.createElement(C, props));

test('News Sources: counts failing feeds, shows health, and an empty table says what to do', async () => {
    const { NewsSources } = await load('src/screens/NewsSources.tsx');
    const actions = { add: async () => null, toggle() {}, remove() {} };
    const feeds = [
        { id: 'a', name: 'The Star', url: 'https://thestar.com.my/rss', lang: 'en', active: 1, last_ts: 1700000000, last_ok: 1, last_items: 12 },
        { id: 'b', name: 'Broken', url: 'javascript:alert(1)', lang: null, active: 0, last_ts: 1700000000, last_ok: 0, last_error: 'timeout' },
        { id: 'c', name: 'New', url: 'https://x.my/feed', lang: 'ms', active: 1, last_ts: null },
    ];
    const h = html(NewsSources, { feeds, actions });
    assert.match(h, /3 sources, <span class="error-message">1 failing<\/span>/);
    assert.match(h, /badge-success">OK/); assert.match(h, /badge-error">Failed/); assert.match(h, /not pulled yet/);
    assert.match(h, /href="#"/, 'a non-web address is never made a link');
    assert.doesNotMatch(h, /href="javascript:/);
    assert.match(html(NewsSources, { feeds: [], actions }), /No sources yet\. Add one above\./);
});

test('Methodology: shows the live figures, and "Unavailable" when they did not load', async () => {
    const { Methodology } = await load('src/screens/Methodology.tsx');
    const ok = html(Methodology, { quality: { total: 200, tagged: 150, withAudience: 100 }, tagReview: { sentiment: { reviewed: 4, rate: 75, low: 30, high: 95 }, sector: { reviewed: 0, rate: null, low: null, high: null }, audience: { reviewed: 0, rate: null, low: null, high: null } } });
    assert.match(ok, /75%/); assert.match(ok, /30–95%/); assert.doesNotMatch(ok, /Unavailable right now/);
    assert.equal((html(Methodology, { quality: null, tagReview: null }).match(/Unavailable right now/g) || []).length, 2);
});

test('Ask PRVAiL: an empty conversation offers suggestions, an answer links its numbered sources, an error is plain text', async () => {
    const { Assistant, AnswerText } = await load('src/screens/Assistant.tsx');
    const props = { clientName: 'Acme', badgeHtml: '<span class="badge">AI-assisted</span>', onLog() {}, ask: async () => ({ answer: 'x' }) };
    const empty = html(Assistant, { ...props, log: [] });
    assert.match(empty, /Client: Acme/); assert.match(empty, /coverage of Acme been like this week/); assert.match(empty, /id="as-clear"[^>]*disabled/);
    const log = [
        { role: 'user', content: 'What happened?' },
        { role: 'assistant', content: 'Coverage was **positive** [1] and [9].\nSecond line', sources: [{ n: 1, url: 'https://a.my/x', title: 'Headline', source: 'The Star', date: '1 Dec' }] },
        { role: 'assistant', content: '<b>boom</b>', error: true },
    ];
    const h = html(Assistant, { ...props, log });
    assert.match(h, /<strong>positive<\/strong>/); assert.match(h, /class="as-cite"[^>]*>\[1\]<\/a>/);
    assert.doesNotMatch(h, />\[9\]<\/a>/, 'a citation with no matching source is plain text');
    assert.match(h, /<ol class="as-sources"[^>]*><li value="1">/); assert.match(h, /The Star, 1 Dec/);
    assert.match(h, /&lt;b&gt;boom&lt;\/b&gt;/, 'text from the server is never read as markup');
    assert.match(h, /id="as-suggest" class="examples" hidden/);
    assert.match(html(AnswerText, { text: 'a [1]', sources: [{ n: 1, url: 'javascript:x', title: 't' }], onCite() {} }), /href="#"/);
});
