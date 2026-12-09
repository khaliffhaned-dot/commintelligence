import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('the dashboard alert is a labelled rule over tagged articles, with a minimum sample, dismissible for the day', () => {
    assert.match(tsx, /alertRow\.n >= 10/, 'at least 10 tagged articles today');
    assert.match(tsx, /alertPriorN >= 20/, 'a baseline needs at least 20 earlier articles');
    assert.match(tsx, /A rule over AI-tagged articles, which can be wrong/);
    assert.match(tsx, /prvail\.dash\.alert/);
    assert.match(tsx, /<div class="dash-alert" role="alert" data-no-pdf>/, 'announced to screen readers, and left out of the PDF');
});

test('choosing a map circle lists that region\'s headlines, with web links only', () => {
    // the region's numbers and headlines open in the map's own popup, so the card stays the map
    const city = fs.readFileSync(new URL('../city-map.ts', import.meta.url), 'utf8');
    assert.match(city, /new maplibregl\.Popup\(\{ maxWidth: '300px', className: 'map-spot'/);
    assert.match(city, /setHTML\(opts\.spotHtml\(r, net\)\)/);
    assert.match(tsx, /spotHtml: regionSpotHtml/);
    assert.match(tsx, /function regionSpotHtml\(r: any, net: number \| null\)/);
    assert.match(tsx, /httpUrl\(i\.url\) !== '#'/, 'a non-web link is shown as text, not a link');
});

test('example chips exist for Claim Check, Narrative Integrity and Entity Search, and say the text is made up', () => {
    for (const k of ['claim', 'integrity', 'entity']) assert.ok(tsx.includes(`exampleChips('${k}')`), k);
    assert.match(tsx, /Try an example \(made-up text\):/);
});

test('keyboard shortcuts ignore typing, need no modifier keys and have a help dialog', () => {
    assert.match(tsx, /function initShortcuts\(\)/);
    assert.match(tsx, /e\.ctrlKey \|\| e\.metaKey \|\| e\.altKey \|\| typing\(e\.target\)/);
    assert.match(tsx, /role="dialog" aria-modal="true" aria-labelledby="shortcuts-title"/);
    assert.match(tsx, /id="open-shortcuts"/);
});

test('phones keep a visible menu button, and dialogs are centred boxes instead of a left-hand panel', () => {
    assert.match(css, /\.header \.nav-toggle svg \{ width: 22px !important; height: 22px !important;/);
    assert.match(css, /\.modal-overlay > \.modal \{ position: relative; inset: auto;/);
});

test('one error no longer removes every screen: the error box goes into the open screen only, escaped', () => {
    const fn = tsx.slice(tsx.indexOf('function renderErrorBoundary'), tsx.indexOf('window.onerror'));
    assert.match(fn, /#main-content \.view:not\(\.view-hidden\)/);
    assert.match(fn, /replace\(\/\[&<>"'\]\/g/, 'the message is escaped');
});
