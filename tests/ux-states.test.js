import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = read('../index.tsx');
const html = read('../index.html');
const css = read('../index.css');

test('shared state helpers say loading, empty, and error with retry in plain words', () => {
    assert.match(app, /function stateLoading\(msg: string\)/, 'loading helper exists');
    assert.match(app, /role="status" aria-live="polite"/, 'loading is announced politely');
    assert.match(app, /function stateEmpty\(title: string, body: string/, 'empty helper exists');
    assert.match(app, /function stateError\(what: string, e: any/, 'error helper exists');
    assert.match(app, /Your work is still here\. Check your connection, then try again\./, 'error explains the fix');
    assert.match(app, /state-box--error" role="alert"/, 'errors are alerts, distinct from loading and empty');
});

test('main screens reuse the helpers and wire retry to a real reload of that screen', () => {
    for (const fn of ['loadFeed()', 'loadWhatsAppFeed()', 'loadSocialFeed()', 'loadTelegramFeed()', 'loadFacebookFeed(platform)', 'renderTeamView()', 'renderOutreachContactsView()', 'renderOutreachPitchesView()', 'renderFeedsView()', 'renderIndicatorsView()', 'renderMeasureObjectivesView()', 'renderDashboardView()', 'renderAccessRequestsCard(el)', 'renderTrialsCard(el)', 'renderSessionsCard(el)', 'renderAuditCard(el)']) {
        assert.ok(app.includes(fn), fn + ' is used as a retry target');
    }
    assert.ok((app.match(/stateError\(/g) || []).length >= 15, 'error-with-retry is used across screens');
    assert.ok((app.match(/stateLoading\(/g) || []).length >= 4, 'loading uses the shared announced helper');
});

test('form errors link to their fields and explain the fix', () => {
    assert.match(app, /function fieldError\(fieldId: string, msgId: string, message: string\)/, 'field error helper exists');
    assert.match(app, /field\.setAttribute\('aria-invalid', 'true'\)/, 'field is marked invalid');
    assert.match(app, /field\.setAttribute\('aria-describedby'/, 'field points at its error text');
    assert.match(app, /field\.focus\(\)/, 'focus moves to the field that needs fixing');
    assert.match(app, /fieldError\('inv-email', 'inv-msg'/, 'invite email error is linked');
    assert.match(app, /fieldError\('org-name-input', 'org-name-msg'/, 'organisation name error is linked');
    assert.match(app, /fieldError\('add-client-website-input', 'add-client-form-err'/, 'add-client website error is linked');
    assert.match(app, /fieldError\('edit-client-website-input', 'edit-client-form-err'/, 'edit-client website error is linked');
    assert.match(html, /id="add-client-form-err" class="error-message" role="alert" hidden/, 'add-client error slot exists and starts hidden');
    assert.match(html, /id="edit-client-form-err" class="error-message" role="alert" hidden/, 'edit-client error slot exists and starts hidden');
});

test('the error boundary offers a screen retry as well as a page reload', () => {
    assert.match(app, /data-boundary-retry>Try this screen again/, 'boundary has a screen retry');
    assert.match(app, /__prvailSwitchView/, 'retry re-renders the current screen');
});

test('state boxes are visually distinct and respect reduced motion', () => {
    assert.match(css, /\.state-box \{/, 'state box style exists');
    assert.match(css, /\.state-box--error \{[^}]*border-color: var\(--lp-red/, 'error box is distinct');
    assert.match(css, /\[aria-invalid="true"\] \{[^}]*border-color: var\(--lp-red/, 'invalid fields are marked in colour too');
    assert.match(css, /prefers-reduced-motion: reduce\) \{\s*html\[data-theme\] body #app-container \.spinner \{ animation: none/, 'spinner stops under reduced motion');
});
