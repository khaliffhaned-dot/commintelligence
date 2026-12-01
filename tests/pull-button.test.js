import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
const mw = fs.readFileSync(new URL('../functions/api/_middleware.js', import.meta.url), 'utf8');

test('a trial cannot start a news pull (the server refuses it), so the app knows the same rule', () => {
    assert.match(mw, /const TRIAL_BLOCKED = \['\/api\/pull'/);
    assert.match(app, /const canPullNews = \(\) => authState\.role === 'owner' && !authState\.org\?\.trialEndsAt;/);
});

test('the dashboard button says Refresh for a trial, and the auto-pull toggle is hidden', () => {
    assert.match(app, /canPull: canPullNews\(\)/);
    assert.match(fs.readFileSync(new URL('../src/dashboard/BriefingDashboard.tsx', import.meta.url), 'utf8'), /\{p\.canPull \? 'Pull latest' : 'Refresh'\}/);
    assert.match(app, /function autoToggleHtml\(\): string \{\s*if \(!canPullNews\(\)\) return '';/);
});

test('the dashboard pull reports what happened instead of silently redrawing', () => {
    const i = app.indexOf("The reply used to be ignored"); assert.ok(i > 0);
    const h = app.slice(i, i + 2000);
    assert.match(h, /const r = await pullLatestNews\(\);/);
    assert.match(h, /r\.error/); assert.match(h, /r\.skipped/); assert.match(h, /r\.newItems/);
    assert.match(h, /every 30 minutes/);
});
