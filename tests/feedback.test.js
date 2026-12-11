import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { api, makeEnv, signUp } from './helpers.js';

test('feedback: a signed-in tester can send a message, with a rating and the screen; bad input is refused', async () => {
    const env = makeEnv(); const u = await signUp(env, { orgName: 'Beta Agency' });
    assert.equal((await api(env, 'feedback', 'POST', { body: { message: 'hello there' } })).status, 401, 'needs a session');
    assert.equal((await api(env, 'feedback', 'POST', { cookie: u.cookie, body: { message: 'hi' } })).status, 400, 'too short');
    assert.equal((await api(env, 'feedback', 'POST', { cookie: u.cookie, body: { message: 'Useful weekly report', rating: 9 } })).status, 400, 'rating 1 to 5');
    const ok = await api(env, 'feedback', 'POST', { cookie: u.cookie, body: { message: 'The weekly report saved me an hour', rating: 5, screen: 'client-coverage-view' } });
    assert.equal(ok.status, 200);
    const row = env.sql.prepare('SELECT org_id, email, screen, rating, message FROM feedback').get();
    assert.deepEqual([row.org_id, row.email, row.screen, row.rating, row.message], [u.org.id, u.email, 'client-coverage-view', 5, 'The weekly report saved me an hour']);
});

test('feedback: only the site admin can read what testers wrote, and it is limited to 20 a day each', async () => {
    const env = makeEnv(); const u = await signUp(env, { orgName: 'Beta Agency' });
    await api(env, 'feedback', 'POST', { cookie: u.cookie, body: { message: 'First thoughts here' } });
    assert.equal((await api(env, 'feedback', 'GET', { cookie: u.cookie })).status, 403, 'an ordinary owner cannot read it');
    let last;
    for (let i = 0; i < 25; i++) last = await api(env, 'feedback', 'POST', { cookie: u.cookie, body: { message: 'More thoughts ' + i } });
    assert.equal(last.status, 429);
});

test('the Feedback trigger sits in the footer and the menu, so it never covers a card', () => {
    const ui = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
    assert.match(ui, /footer\.insertBefore\(b, footer\.querySelector\('\.app-footer__sep'\)\)/);
    assert.match(ui, /feedback-open--menu/);
    assert.doesNotMatch(css, /\.feedback-open \{[^}]*position: fixed/, 'no floating pill over the content');
    assert.match(css, /\.feedback-open--menu \{ display: none;/);
    assert.match(css, /@media \(max-width: 768px\) \{ \.feedback-open--menu \{ display: block; \} \}/);
});

test('screens: Feedback button on every screen, More tools holds Engage and Measure, Weekly report on the briefing', () => {
    const ui = fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8');
    for (const s of ['ensureFeedbackButton()', "fetch('/api/feedback'".replace("fetch(", "apiFetch("), 'id="nav-more"', 'More tools', 'renderFeedbackCard', 'onWeekly:']) assert.ok(ui.includes(s), s);
    const nav = ui.slice(ui.indexOf('id="nav-more"'), ui.indexOf('<div class="nav-group" role="presentation">Team</div>'));
    for (const v of ['amplify-campaign-view', 'engage-newsroom-view', 'measure-objectives-view']) assert.ok(nav.includes(`data-view="${v}"`), v + ' is under More tools');
    for (const v of ['signal-feed-view', 'veritas-claim-view', 'aegis-3r-view']) assert.ok(!nav.includes(`data-view="${v}"`), v + ' stays in the main menu');
    assert.ok(fs.readFileSync(new URL('../src/dashboard/BriefingDashboard.tsx', import.meta.url), 'utf8').includes('id="dash-weekly-report"'));
});
