import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const tsx = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const start = tsx.indexOf('function renderEngagePrepView');
const body = tsx.slice(start, tsx.indexOf('Renders Communicate: Campaign Builder View', start));

test('Prep Lab is one sidebar item under Engage, with a view container and a renderer', () => {
    assert.match(tsx, /data-view="engage-prep-view">Prep Lab<\/a>/);
    assert.match(tsx, /<div id="engage-prep-view" class="view view-hidden"><\/div>/);
    assert.match(tsx, /'engage-prep-view': renderEngagePrepView,/);
    assert.equal((tsx.match(/data-view="engage-prep-view"/g) || []).length, 1, 'one entry, not one per tool');
});

test('Prep Lab runs on the shared Workers AI endpoint and keeps to the product rules', () => {
    assert.ok(body.includes('generateJson(prompt)'), 'uses /api/ai (Cloudflare Workers AI), no other provider');
    assert.doesNotMatch(body, /gemini|openai|fetch\(['"]https?:/i);
    assert.match(body, /do not invent facts, figures, dates or quotes/i, 'interview answers use placeholders instead of invented facts');
    assert.match(body, /do not give a numeric score/i, 'no made-up resonance score');
    assert.equal((body.match(/AI estimate/g) || []).length >= 1, true, 'output is labelled as an estimate');
    assert.ok(body.includes('escapeHtml(topic)'), 'what the user typed is escaped before it is shown');
});
