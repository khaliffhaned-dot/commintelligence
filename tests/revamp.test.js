import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = read('../index.css');
const mw = read('../functions/api/_middleware.js');

test('UI revamp: the app shell uses the design tokens, one rail width, and a sticky header', () => {
    const start = css.indexOf('UI revamp (final layer)');
    assert.ok(start > 0, 'revamp layer exists');
    const layer = css.slice(start);
    assert.match(layer, /--ui-rail: 15rem/, 'one rail width token');
    assert.match(layer, /grid-template-columns: var\(--ui-rail\) minmax\(0, 1fr\)/, 'rail plus fluid main, no fixed page width');
    assert.match(layer, /\.sidebar \{[^}]*width: var\(--ui-rail\)/, 'sidebar takes the rail width');
    assert.match(layer, /background: var\(--ps-card\)/, 'sidebar uses the card token, not a hard colour');
    assert.match(layer, /\.header \{[^}]*position: sticky/, 'top bar stays in reach');
    assert.match(layer, /top: 0/, 'header sticks to the top');
    assert.match(layer, /max-width: var\(--ui-measure\)/, 'content column is capped and centred');
    assert.match(layer, /margin-inline: auto/, 'column is centred');
});

test('UI revamp: tables scroll inside their box, the page never scrolls sideways', () => {
    const layer = css.slice(css.indexOf('UI revamp (final layer)'));
    assert.match(layer, /\.table-wrap,[^}]*overflow-x: auto/, 'table wrappers scroll on their own');
    assert.match(layer, /max-width: 100%/, 'wrappers cannot widen the page');
    assert.match(layer, /overflow-wrap: anywhere/, 'long cell text wraps');
    assert.match(layer, /border-collapse: collapse/, 'one clean table grid');
});

test('UI revamp: active menu state, focus, phone drawer and reduced motion are covered', () => {
    const layer = css.slice(css.indexOf('UI revamp (final layer)'));
    assert.match(layer, /\.sub-nav-item\.active \{[^}]*box-shadow: inset 3px 0 0 var\(--primary\)/, 'current screen reads at a glance');
    assert.match(layer, /\.input:focus,[^}]*border-color: var\(--primary\)/, 'fields show focus');
    assert.match(layer, /@media \(max-width: 768px\)/, 'phone layout');
    assert.match(layer, /body\.nav-open #app-container \.sidebar \{ transform: translateX\(0\)/, 'drawer opens');
    assert.match(layer, /prefers-reduced-motion: reduce/, 'motion can be turned off');
});

test('middleware revamp: every API answer carries the same headers from one place', () => {
    assert.match(mw, /const API_HEADERS = \(requestId\) => \(\{/, 'one header builder');
    assert.match(mw, /'X-Request-Id': requestId/, 'request id present');
    assert.match(mw, /'X-API-Version': API_VERSION/, 'API version present');
    assert.match(mw, /'Cache-Control': 'no-store'/, 'private answers are not cached');
    assert.match(mw, /'X-Content-Type-Options': 'nosniff'/, 'content type cannot be guessed');
    // One builder, called once, applied on both the fast path and the clone path.
    assert.equal((mw.match(/API_HEADERS\(requestId\)/g) || []).length, 1, 'one builder call');
    assert.match(mw, /const headers = API_HEADERS\(requestId\);/, 'the builder result is reused');
    assert.match(mw, /for \(const \[k, v\] of Object\.entries\(headers\)\) res\.headers\.set/, 'fast path applies it');
    assert.match(mw, /for \(const \[k, v\] of Object\.entries\(headers\)\) out\.headers\.set/, 'clone path applies it');
    assert.doesNotMatch(mw, /res\.headers\.set\('X-API-Version'/, 'no second hand-written copy');
});

test('middleware revamp: the gates are unchanged (CSRF, session, viewer, trial, audit)', () => {
    for (const t of [/X-Requested-With.*!== 'fetch'/, /Please sign in\./, /read_only/, /trial_ended/, /data\._audited/, /WRITES_PER_ORG/, /MAX_BODY_BYTES/]) {
        assert.match(mw, t);
    }
});
