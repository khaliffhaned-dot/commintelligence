import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('a trial, invite, reset, verify or sign-in link opens its screen straight away, once, without a click on Sign in', () => {
    const app = read('../index.tsx');
    assert.match(app, /!emailLinkOpened && \/\[\?&\]\(trial\|invite\|reset\|verify\|magic\)=\/\.test\(location\.search\)/);
    assert.match(app, /emailLinkOpened = true;/);
    assert.match(app, /querySelector<HTMLElement>\('\[data-launch\]'\)\?\.click\(\)/);
});

test('third-party libraries load asynchronously, so a slow CDN cannot hold up the app or the sign-up page', () => {
    const html = read('../index.html');
    const tags = html.match(/<script [^>]*src="https:\/\/(?:unpkg\.com|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net)[^"]*"[^>]*>/g) || [];
    assert.equal(tags.length, 4);
    for (const t of tags) assert.match(t, /^<script async /, t);
    assert.match(html, /<script type="module" src="index\.tsx"><\/script>/);
});
