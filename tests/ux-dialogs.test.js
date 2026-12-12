import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = read('../index.tsx');
const html = read('../index.html');
const css = read('../index.css');

test('error toasts are announced as alerts, success toasts stay polite', () => {
    assert.match(app, /if \(type === 'error'\) toast\.setAttribute\('role', 'alert'\)/, 'error toast must use role=alert');
    assert.match(html, /id="toast-container" role="status" aria-live="polite"/, 'container stays a polite status region');
});

test('dialogs trap focus, close on Escape, and return focus to the opener', () => {
    assert.match(app, /function trapDialogFocus\(overlay: HTMLElement\)/, 'focus trap helper exists');
    assert.match(app, /overlay\.dispatchEvent\(new CustomEvent\('dialog-escape'/, 'Escape raises a dialog-escape event');
    assert.match(app, /prev\?\.focus\?\.\(\)/, 'focus returns to the opener on close');
    assert.match(app, /untrap = trapDialogFocus\(overlay\)/, 'confirmation and edit dialogs use the trap');
    assert.match(app, /function openDialog\(overlay: HTMLElement\)/, 'shared dialog opener exists');
});

test('every static dialog has a dialog role, a modal flag, and a labelled title', () => {
    for (const id of ['confirmation-modal-title', 'info-modal-title', 'edit-client-title']) {
        assert.ok(html.includes(`aria-labelledby="${id}"`), id + ' is referenced');
        assert.ok(html.includes(`id="${id}"`), id + ' exists');
    }
    assert.equal((html.match(/role="dialog" aria-modal="true"/g) || []).length >= 4, true, 'at least four labelled dialogs');
    assert.match(html, /id="confirmation-confirm-button" data-autofocus/, 'confirm button takes first focus');
    assert.match(html, /id="client-name-input" data-autofocus/, 'add-client first field takes first focus');
});

test('switching views moves focus to the main content', () => {
    assert.match(app, /document\.getElementById\('main-content'\)\?\.focus\(\{ preventScroll: true \}\)/, 'view switch focuses main content without scrolling');
});

test('one focus ring, scrollable dialogs, 44px touch targets, reduced motion', () => {
    assert.match(css, /body :focus-visible \{ outline: 3px solid var\(--primary/, 'single strong focus ring');
    assert.match(css, /\.modal \{ max-height: calc\(100dvh - 2rem\); overflow-y: auto; \}/, 'dialogs scroll inside the viewport');
    assert.match(css, /@media \(pointer: coarse\)/, 'touch targets only on touch pointers');
    assert.match(css, /min-height: 44px/, '44px minimum touch height');
    assert.match(css, /prefers-reduced-motion: reduce\) \{\s*html\[data-theme\] body \.modal \{ transition: none/, 'reduced motion removes dialog animation');
});
