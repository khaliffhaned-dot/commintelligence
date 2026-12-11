import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { transformSync } from 'esbuild';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const C = await import('data:text/javascript;base64,' + Buffer.from(transformSync(read('../composer.ts'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const tsx = read('../index.tsx'), css = read('../index.css');
const { variantText, tagsFromText, pitchSubject, bannedFromText, examplesFromText, examplesToText, langAttr } = C;

test('options: four languages that match what the API accepts, five formats, three quality choices described by purpose', () => {
    assert.deepEqual(C.COMPOSER_LANGUAGES.map((l) => l.value), ['en', 'ms', 'zh', 'ta']);
    assert.deepEqual(C.COMPOSER_FORMATS.map((f) => f.value), ['general', 'social', 'press', 'email', 'ad']);
    assert.deepEqual(C.COMPOSER_QUALITIES.map((q) => q.value), ['standard', 'fast', 'polish']);
    assert.equal(langAttr('zh'), 'zh-Hans');
    assert.equal(langAttr('nope'), 'en');
    assert.doesNotMatch(JSON.stringify([C.COMPOSER_LANGUAGES, C.COMPOSER_FORMATS, C.COMPOSER_QUALITIES]), /llama|qwen|sea-lion|gpt|mistral|@cf\/|deepseek|gemma/i, 'no model is named');
});

test('copy text: headline, body, call to action and hashtags, empty parts left out', () => {
    assert.equal(variantText({ headline: ' Big news ', body: 'Body.', cta: 'Read more', hashtags: ['#a', '#b'] }), 'Big news\n\nBody.\n\nRead more\n\n#a #b');
    assert.equal(variantText({ headline: '', body: 'Only body', hashtags: [] }), 'Only body');
    assert.equal(variantText({}), '');
});

test('hashtags typed in one box are split, cleaned, de-duplicated and capped', () => {
    assert.deepEqual(tagsFromText('esg, #Malaysia  net-zero ESG'), ['#esg', '#Malaysia', '#netzero']);
    assert.equal(tagsFromText('a b c d e f g h i j').length, 8);
    assert.deepEqual(tagsFromText(''), []);
});

test('pitch subject: the headline, else the start of the body', () => {
    assert.equal(pitchSubject({ headline: 'Our ESG report is here', body: 'x' }), 'Our ESG report is here');
    assert.equal(pitchSubject({ headline: '', body: 'word '.repeat(60) }).length <= 120, true);
    assert.match(pitchSubject({ headline: '', body: 'word '.repeat(60) }), /…$/);
    assert.equal(pitchSubject({}), '');
});

test('brand voice boxes: banned words one per line or comma separated; examples separated by a --- line; both round-trip', () => {
    assert.deepEqual(bannedFromText('Cheap, BEST\n best \n\nfree'), ['cheap', 'best', 'free']);
    assert.equal(bannedFromText(Array.from({ length: 50 }, (_, i) => 'w' + i).join(',')).length, 30);
    assert.deepEqual(examplesFromText('First example.\nSecond line.\n---\nSecond example.\n  ---  \n\n---\nThird.\n---\nFourth'), ['First example.\nSecond line.', 'Second example.', 'Third.']);
    assert.deepEqual(examplesFromText(examplesToText(['One', 'Two'])), ['One', 'Two']);
    assert.deepEqual(examplesFromText(''), []);
});

test('the Composer screen: in the Engage menu, calls the drafting and brand voice endpoints, shows options side by side with copy and add-to-pitch-board, and names no model anywhere on screen', () => {
    assert.match(tsx, /from '\.\/composer';/);
    assert.match(tsx, /data-view="amplify-composer-view">Composer<\/a>/);
    assert.match(tsx, /<div id="amplify-composer-view" class="view view-hidden"><\/div>/);
    assert.match(tsx, /'amplify-composer-view': renderAmplifyComposerView/);
    const view = tsx.slice(tsx.indexOf('async function renderAmplifyComposerView()'), tsx.indexOf('/** Renders Due Diligence: Entity Vetting View */'));
    for (const t of [/<h2>Composer<\/h2>/, /apiFetch\('\/api\/draft'/, /apiFetch\('\/api\/brand-voice'/, /method: 'PUT'/, /apiFetch\('\/api\/pitches'/, /status: 'Drafted'/, /data-copy-variant/, /data-to-pitch/, /Add to Pitch Board/, /Recent drafts/, /Brand voice/, /class="vgrid"/, /maxlength="2000"/]) assert.match(view, t);
    assert.doesNotMatch(view, /llama|qwen|sea-lion|gpt-oss|mistral|deepseek|gemma|@cf\/|out\.model|\.model\b/i, 'no model on screen, and the response\'s model is never read');
    assert.match(view, /escapeHtml\(d\.headline\)/);
    assert.match(css, /\.vgrid \{/);
});
