import test from 'node:test';
import assert from 'node:assert/strict';
import { detect3R } from '../functions/_lib/r3.js';
import { alertReason } from '../functions/_lib/livealerts.js';
import { api, makeEnv, signUp } from './helpers.js';

test('3R: stories about race, religion or royalty are found, with how heated the wording is', () => {
    const roy = detect3R('Police probe viral video insulting Sultan of Selangor');
    assert.deepEqual([roy.cats, roy.heated, roy.level], [['royalty'], true, 'issue']);
    assert.deepEqual(detect3R('Racial remarks spark outrage online').cats, ['race']);
    const church = detect3R('Church vandalised overnight, police investigate');
    assert.deepEqual([church.cats, church.heated], [['religion'], true]);
    const meet = detect3R('Muslim and Christian leaders meet for interfaith dialogue');
    assert.deepEqual([meet.cats, meet.heated, meet.level], [['religion'], false, 'mention']);
    assert.equal(detect3R('Jakim issues fatwa on online gambling').cats[0], 'religion');
    assert.equal(detect3R('Menghina Sultan: lelaki ditahan polis').heated, true, 'Malay');
    assert.deepEqual(detect3R('Agong grants audience to new ambassadors').level, 'mention');
});

test('3R: brand names and everyday words are not flagged', () => {
    for (const t of ['Royal Selangor opens a new flagship store', 'Bank Islam posts record quarterly profit', 'Maybank Islamic launches a sukuk programme', 'Royal Malaysian Police unveil traffic plan',
        'Formula 1 race returns to Sepang', 'Chinese New Year sales lift retailers', 'Royal Enfield expands its Malaysian dealer network', 'Halal certification hub opens in Johor', 'Indian Ocean shipping rates climb'])
        assert.equal(detect3R(t), null, t);
    assert.equal(detect3R(''), null); assert.equal(detect3R('Ok'), null);
});

test('3R: a heated story is an alert reason, joined to the others, and an ordinary one changes nothing', () => {
    const ev = (o) => ({ sentiment: 'Neutral', risk: 'none', risk_conf: 0, title: 'Quarterly results beat forecasts', ...o });
    assert.equal(alertReason(ev({}), 60), null);
    assert.equal(alertReason(ev({ title: 'Police probe viral video insulting Sultan of Selangor' }), 60), '3r');
    assert.equal(alertReason(ev({ sentiment: 'Negative', title: 'Racial remarks spark outrage online' }), 60), 'negative+3r');
    assert.equal(alertReason(ev({ sentiment: 'Negative', risk: 'hate_racial', risk_conf: 90, title: 'Racial remarks spark outrage online' }), 60), 'negative+risk+3r');
    assert.equal(alertReason(ev({ title: 'Muslim and Christian leaders meet for interfaith dialogue' }), 60), null, 'a mention is not an alert');
    assert.equal(alertReason({ sentiment: 'Negative', risk: 'scam', risk_conf: 90 }, 60), 'negative+risk', 'an event with no title is as before');
});

test('/api/r3: counts and lists the stored stories, marks the ones naming a client, and answers a summary for the badge', async () => {
    const env = makeEnv();
    const owner = await signUp(env, { orgName: 'Alpha' });
    const now = Math.floor(Date.now() / 1000);
    env.sql.prepare('INSERT INTO clients (id, org_id, name, industry, created_at, updated_at) VALUES (?,?,?,?,?,?)').run('c1', owner.org.id, 'Zorblax', 'Retail', now, now);
    const put = (id, title, ago) => env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,0)').run(id, title, 'https://x.my/' + id, 'x.my', now - ago, now);
    put('a', 'Zorblax apologises after racial remarks spark outrage', 3600);
    put('b', 'Muslim and Christian leaders meet for interfaith dialogue', 7200);
    put('c', 'Royal Selangor opens a new store', 100);
    put('d', 'Police probe viral video insulting Sultan of Selangor', 40 * 86400);
    const r = await api(env, 'r3', 'GET', { cookie: owner.cookie, qs: '?days=7&level=all' });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.summary.issues, r.body.summary.mentions, r.body.summary.issuesLast24h], [1, 1, 1], 'the old story and the brand are not counted');
    assert.equal(r.body.stories[0].id, 'a'); assert.deepEqual(r.body.stories[0].clients, ['Zorblax']); assert.equal(r.body.stories[0].heated, true);
    assert.equal((await api(env, 'r3', 'GET', { cookie: owner.cookie, qs: '?days=7' })).body.stories.length, 1, 'issues only by default');
    assert.equal((await api(env, 'r3', 'GET', { cookie: owner.cookie, qs: '?days=7&level=all&cat=religion' })).body.stories.length, 1);
    const s = await api(env, 'r3', 'GET', { cookie: owner.cookie, qs: '?days=1&summary=1' });
    assert.equal(s.body.summary.issues, 1); assert.equal(s.body.stories, undefined);
});

test('the 3R screen and header badge exist and are built with DOM calls', async () => {
    const fs = await import('node:fs');
    const v = fs.readFileSync(new URL('../r3-view.ts', import.meta.url), 'utf8');
    assert.ok(v.includes('Protect: 3R Watch') && v.includes('take legal advice') && v.includes('a mention is not a finding'));
    assert.ok(!/innerHTML/.test(v));
    assert.ok(fs.readFileSync(new URL('../topbar.ts', import.meta.url), 'utf8').includes('/api/r3?days=1&summary=1'));
    assert.match(fs.readFileSync(new URL('../index.tsx', import.meta.url), 'utf8'), /data-view="aegis-3r-view">3R Watch/);
});
