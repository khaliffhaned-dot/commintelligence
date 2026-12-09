import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
const page = fs.readFileSync(new URL('../src/dashboard/BriefingDashboard.tsx', import.meta.url), 'utf8');
const cron = fs.readFileSync(new URL('../cron-worker/wrangler.jsonc', import.meta.url), 'utf8');

test('news is collected by the app every 5 minutes, with nothing for a person to press', () => {
    assert.match(cron, /"crons": \["\*\/5 \* \* \* \*"/);
    for (const gone of ['intel-pull-button', 'dash-pull-button', 'auto-pull-toggle', 'autoToggleHtml', 'autoPullOn', 'pullAndReload', 'pullSocialNow']) assert.ok(!app.includes(gone), gone + ' is gone from the app');
    assert.ok(!page.includes('dash-pull-button') && !page.includes('Pull latest'), 'the briefing has no pull button');
    assert.ok(!/Pull latest/.test(app), 'no screen tells anyone to pull');
});

test('the open screens re-read what is stored on their own: the feed every minute, the briefing every 5 minutes', () => {
    assert.match(app, /const FEED_POLL_MS = 60000;/);
    assert.match(app, /\}, FEED_POLL_MS\);/);
    assert.match(app, /dashRefreshId = setInterval\([\s\S]{0,300}\}, 300000\);/);
    assert.ok(!app.includes('every 30 minutes'), 'the wording says 5 minutes');
});
