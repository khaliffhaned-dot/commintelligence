import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, load, site } from './helpers.js';

const importCsv = (env, cookie, csv, extra = {}) => api(env, 'contacts', 'POST', { cookie, body: { csv, ...extra } });
const list = async (env, cookie) => (await api(env, 'contacts', 'GET', { cookie })).body.contacts;

test('parseCsv: quotes, commas, line breaks, separators and byte-order marks', async () => {
    const { parseCsv } = await load('functions/_lib/csv.js');
    assert.deepEqual(parseCsv('a,b,c\n1,2,3\n').rows, [['a', 'b', 'c'], ['1', '2', '3']]);
    assert.deepEqual(parseCsv('a,b\r\n1,2\r\n3,4').rows, [['a', 'b'], ['1', '2'], ['3', '4']], 'Windows line endings, no final newline');
    assert.deepEqual(parseCsv('a,b\r1,2').rows, [['a', 'b'], ['1', '2']], 'old Mac line endings');
    assert.deepEqual(parseCsv('name,notes\n"Lee, Sam","He said ""hi"""\n').rows[1], ['Lee, Sam', 'He said "hi"'], 'commas and doubled quotes inside quotes');
    assert.deepEqual(parseCsv('name,notes\n"Sam","line one\nline two"\n').rows[1], ['Sam', 'line one\nline two'], 'a line break inside quotes stays in the cell');
    assert.deepEqual(parseCsv('﻿name,email\nA,a@x.my').rows[0], ['name', 'email'], 'byte-order mark from Excel is dropped');
    assert.deepEqual(parseCsv('name;email\nA;a@x.my').rows, [['name', 'email'], ['A', 'a@x.my']], 'semicolon separator');
    assert.deepEqual(parseCsv('name\temail\nA\ta@x.my').rows, [['name', 'email'], ['A', 'a@x.my']], 'tab separator');
    assert.equal(parseCsv('name,email\nA,a@x.my\n').delimiter, ',');
    assert.deepEqual(parseCsv('a,b\n\n,\n1,2\n   ,  \n').rows, [['a', 'b'], ['1', '2']], 'blank rows are dropped');
    assert.deepEqual(parseCsv('a,b\n5" screen,2').rows[1], ['5" screen', '2'], 'a quote in the middle of a value is just a character');
    assert.deepEqual(parseCsv('a,b\n1,').rows[1], ['1', ''], 'trailing empty cell');
    assert.ok(parseCsv('a,b\n"never closed,2').error, 'an unclosed quote is reported');
    assert.ok(parseCsv('').error);
    assert.ok(parseCsv('   \n  ').error);
    assert.ok(parseCsv(null).error);
});

test('mapColumns and rowsToContacts: recognises common headers from media databases and spreadsheets', async () => {
    const { mapColumns, rowsToContacts, MAX_CSV_ROWS } = await load('functions/_lib/csv.js');
    const m = mapColumns(['Full Name', 'Publication', 'E-mail Address', 'Section', 'Remarks', 'Twitter', 'Phone']);
    assert.deepEqual(m.cols, { name: 0, outlet: 1, email: 2, beat: 3, notes: 4 });
    assert.deepEqual(m.ignored, ['Twitter', 'Phone'], 'unknown columns are listed, not guessed at');
    assert.ok(mapColumns(['Outlet', 'Email']).error, 'a name column is required');
    assert.ok(mapColumns(['Aisha Rahman', 'The Edge', 'aisha@edge.my']).error, 'a file without a header row is refused instead of treating the first contact as headers');
    assert.deepEqual(mapColumns(['NAME', 'media_outlet'.replace('_', ' ')]).cols, { name: 0, outlet: 1 }, 'case-insensitive');
    assert.equal(mapColumns(['first_name', 'last-name', 'email']).cols.first, 0, 'underscores and hyphens are ignored');

    const r = rowsToContacts([['First name', 'Last name', 'Outlet', 'Email'], ['Aisha', 'Rahman', 'The Edge', 'AISHA@Edge.my'], ['', '', 'No Person', '']]);
    assert.deepEqual(r.records[0], { row: 2, name: 'Aisha Rahman', outlet: 'The Edge', email: 'aisha@edge.my', beat: '', notes: '' }, 'first and last name are joined; email lower-cased');
    assert.equal(r.records[1].name, '');
    assert.equal(r.records[1].row, 3);
    assert.ok(rowsToContacts([['name']]).error, 'a header with no contacts');
    assert.ok(rowsToContacts([['name'], ...Array.from({ length: MAX_CSV_ROWS + 1 }, (_, i) => ['n' + i])]).error, 'too many contacts');
    assert.equal(rowsToContacts([['name'], ...Array.from({ length: MAX_CSV_ROWS }, (_, i) => ['n' + i])]).records.length, MAX_CSV_ROWS, 'exactly the limit is fine');
});

test('import: a preview writes nothing, says what would happen row by row, and the real import follows it', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    await api(env, 'contacts', 'POST', { cookie: u.cookie, body: { name: 'Existing Person', outlet: 'FMT', email: 'exist@fmt.my' } });
    await api(env, 'contacts', 'POST', { cookie: u.cookie, body: { name: 'No Email Person', outlet: 'Bernama' } });
    const csv = [
        'Name,Outlet,Email,Beat,Notes,Twitter',
        'Aisha Rahman,The Edge,aisha@edge.my,Banking,Prefers morning calls,@aisha',
        '"Lee, Sam",Star,SAM@star.my,Tech,"Met at the ""PR Summit"""',
        'Dup In File,Star,sam@star.my,,',            // same email as the row above
        'Existing Again,FMT,EXIST@fmt.my,,',         // already in the list (email)
        'No Email Person,Bernama,,,',                // already in the list (name + outlet)
        ',Bernama,nobody@b.my,,',                    // no name
        'Bad Email,Bernama,not-an-email,,',
        'Zul Hakim,Sinar,,Property,',
    ].join('\n');

    const before = (await list(env, u.cookie)).length;
    const dry = await importCsv(env, u.cookie, csv);
    assert.equal(dry.status, 200);
    assert.equal(dry.body.dryRun, true);
    assert.equal(dry.body.total, 8);
    assert.equal(dry.body.willAdd, 3);
    assert.deepEqual(dry.body.skipped, { invalid: 2, duplicate: 3, overLimit: 0 });
    assert.deepEqual(dry.body.ignoredColumns, ['Twitter']);
    assert.equal(dry.body.columns.email, 'Email');
    const reasons = Object.fromEntries(dry.body.rows.filter((r) => r.status === 'skip').map((r) => [r.row, r.reason]));
    assert.match(reasons[4], /same email/, 'a duplicate inside the file is caught');
    assert.match(reasons[5], /same email/);
    assert.match(reasons[6], /same name and outlet/);
    assert.match(reasons[7], /No name/);
    assert.match(reasons[8], /not valid/);
    assert.equal((await list(env, u.cookie)).length, before, 'the preview wrote nothing');

    const omitted = await importCsv(env, u.cookie, csv, {});
    assert.equal(omitted.body.dryRun, true, 'writing must be asked for: leaving dryRun out is still a preview');
    assert.equal((await list(env, u.cookie)).length, before);

    const real = await importCsv(env, u.cookie, csv, { dryRun: false });
    assert.equal(real.status, 200);
    assert.equal(real.body.added, 3);
    const all = await list(env, u.cookie);
    assert.equal(all.length, before + 3);
    const lee = all.find((c) => c.name === 'Lee, Sam');
    assert.deepEqual([lee.email, lee.outlet, lee.beat, lee.notes], ['sam@star.my', 'Star', 'Tech', 'Met at the "PR Summit"']);
    assert.equal(all.find((c) => c.name === 'Aisha Rahman').notes, 'Prefers morning calls');

    const again = await importCsv(env, u.cookie, csv, { dryRun: false });
    assert.equal(again.body.added, 0, 'importing the same file twice adds nothing');
    assert.equal((await list(env, u.cookie)).length, before + 3);
});

test('import: file errors, size limits, the contact cap and the rate limit', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    assert.equal((await api(env, 'contacts', 'POST', { cookie: u.cookie, body: { csv: 123 } })).status, 400);
    assert.equal((await importCsv(env, u.cookie, '')).status, 400);
    assert.equal((await importCsv(env, u.cookie, 'Outlet,Email\nThe Edge,a@b.my')).status, 400, 'no name column');
    assert.match((await importCsv(env, u.cookie, 'Aisha,The Edge\nBen,Star')).body.error, /first row must name the columns/i);
    assert.equal((await importCsv(env, u.cookie, 'name\n"broken')).status, 400);
    assert.equal((await importCsv(env, u.cookie, 'name\n' + 'x'.repeat(600 * 1024))).status, 413);
    assert.equal((await importCsv(env, u.cookie, 'name\n' + Array.from({ length: 1001 }, (_, i) => 'P' + i).join('\n'))).status, 400, 'more than 1000 rows');

    // 1,000 contacts import in one go (batched), and the 1,001st is turned away
    const thousand = 'name,email\n' + Array.from({ length: 1000 }, (_, i) => `Person ${i},p${i}@x.my`).join('\n');
    const r = await importCsv(env, u.cookie, thousand, { dryRun: false });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.added, 1000);
    assert.equal((await list(env, u.cookie)).length, 1000);
    const over = await importCsv(env, u.cookie, 'name,email\nOne More,more@x.my', { dryRun: false });
    assert.equal(over.body.added, 0);
    assert.equal(over.body.skipped.overLimit, 1);
    assert.equal((await api(env, 'contacts', 'POST', { cookie: u.cookie, body: { name: 'Single add over cap' } })).status, 400);

    // previews are free, real imports are limited per hour (20); this organisation has used 3
    const other = await signUp(env);
    for (let i = 0; i < 20; i++) assert.equal((await importCsv(env, other.cookie, `name\nP${i}`, { dryRun: false })).status, 200);
    assert.equal((await importCsv(env, other.cookie, 'name\nOne More', { dryRun: false })).status, 429);
    assert.equal((await importCsv(env, other.cookie, 'name\nOne More')).status, 200, 'previewing is not limited');
});

test('import: organisations are separate, and spreadsheet formulas are stored as plain text', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    await importCsv(env, a.cookie, 'name,email\nShared Name,shared@x.my', { dryRun: false });
    const forB = await importCsv(env, b.cookie, 'name,email\nShared Name,shared@x.my');
    assert.equal(forB.body.willAdd, 1, 'another organisation\'s contacts are not duplicates');
    assert.equal((await list(env, b.cookie)).length, 0);

    await importCsv(env, a.cookie, 'name,outlet,notes\n"=HYPERLINK(""http://evil.example"",""x"")",+cmd|calc,@SUM(A1)', { dryRun: false });
    const evil = (await list(env, a.cookie)).find((c) => c.name.startsWith('=HYPERLINK'));
    assert.ok(evil, 'stored as typed; the browser neutralises formulas when it exports');
    assert.equal(evil.outlet, '+cmd|calc');
});

test('contacts: editing', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const c1 = (await api(env, 'contacts', 'POST', { cookie: a.cookie, body: { name: 'Aisha', outlet: 'The Edge', email: 'aisha@edge.my', beat: 'Banking', notes: 'n' } })).body.id;
    const c2 = (await api(env, 'contacts', 'POST', { cookie: a.cookie, body: { name: 'Ben', email: 'ben@star.my' } })).body.id;
    const patch = (cookie, id, body) => api(env, 'contacts', 'PATCH', { cookie, qs: '?id=' + id, body });
    const get = async (id) => (await list(env, a.cookie)).find((c) => c.id === id);

    assert.equal((await patch(a.cookie, c1, { outlet: 'Malay Mail' })).status, 200);
    let c = await get(c1);
    assert.deepEqual([c.name, c.outlet, c.email, c.beat, c.notes], ['Aisha', 'Malay Mail', 'aisha@edge.my', 'Banking', 'n'], 'other fields are kept');
    assert.equal((await patch(a.cookie, c1, { email: 'AISHA.R@Edge.my', beat: '', notes: '' })).status, 200);
    c = await get(c1);
    assert.deepEqual([c.email, c.beat, c.notes], ['aisha.r@edge.my', null, null], 'email is lower-cased; blank clears');
    assert.equal((await patch(a.cookie, c1, { email: 'aisha.r@edge.my' })).status, 200, 'saving your own email again is fine');
    assert.equal((await patch(a.cookie, c1, { email: 'ben@star.my' })).status, 409, 'cannot take another contact\'s email');
    assert.equal((await patch(a.cookie, c1, { email: 'nope' })).status, 400);
    assert.equal((await patch(a.cookie, c1, { name: '   ' })).status, 400);
    assert.equal((await patch(a.cookie, 'missing', { name: 'x' })).status, 404);
    assert.equal((await patch(b.cookie, c1, { name: 'Hijacked' })).status, 404, 'another organisation cannot edit it');
    assert.equal((await get(c1)).name, 'Aisha');
    assert.equal((await patch(a.cookie, c2, { email: '' })).status, 200, 'an email can be removed');
    assert.equal((await api(env, 'contacts', 'PATCH', { cookie: a.cookie, body: {} })).status, 400, 'id is required');
});

test('pitches: editing the subject, campaign, contact and client; links stay inside the organisation', async () => {
    const env = makeEnv();
    const a = await signUp(env, { orgName: 'Agency A' });
    const b = await signUp(env, { orgName: 'Agency B' });
    const contact = (await api(env, 'contacts', 'POST', { cookie: a.cookie, body: { name: 'Aisha', outlet: 'The Edge' } })).body.id;
    const bContact = (await api(env, 'contacts', 'POST', { cookie: b.cookie, body: { name: 'Other' } })).body.id;
    const maybank = (await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('Maybank') })).body.id;
    const cimb = (await api(env, 'clients', 'POST', { cookie: a.cookie, body: site('CIMB') })).body.id;
    const bClient = (await api(env, 'clients', 'POST', { cookie: b.cookie, body: site('Other Client') })).body.id;
    const pitchId = (await api(env, 'pitches', 'POST', { cookie: a.cookie, body: { subject: 'Original', status: 'Sent' } })).body.id;
    const patch = (cookie, body) => api(env, 'pitches', 'PATCH', { cookie, qs: '?id=' + pitchId, body });
    const row = async () => (await api(env, 'pitches', 'GET', { cookie: a.cookie })).body.pitches.find((p) => p.id === pitchId);

    assert.equal((await patch(a.cookie, { subject: 'New subject', campaign: 'Q4 launch', contactId: contact, clientId: maybank })).status, 200);
    let p = await row();
    assert.deepEqual([p.subject, p.campaignName, p.contactName, p.clientName, p.status], ['New subject', 'Q4 launch', 'Aisha', 'Maybank', 'Sent']);
    assert.equal((await patch(a.cookie, { clientId: cimb })).status, 200);
    assert.equal((await row()).clientName, 'CIMB');
    assert.equal((await patch(a.cookie, { subject: '  ' })).status, 400);
    assert.equal((await patch(a.cookie, { clientId: bClient })).status, 400, 'another organisation\'s client');
    assert.equal((await patch(a.cookie, { contactId: bContact })).status, 400, 'another organisation\'s contact');
    assert.equal((await patch(a.cookie, { clientId: 'nope' })).status, 400);
    assert.equal((await row()).clientName, 'CIMB', 'a refused edit changes nothing');
    assert.equal((await patch(b.cookie, { subject: 'Hijack' })).status, 404);

    assert.equal((await patch(a.cookie, { clientId: null, contactId: null, campaign: '' })).status, 200);
    p = await row();
    assert.deepEqual([p.clientName, p.contactName, p.campaignName], [null, null, null], 'links and campaign can be removed');
    assert.equal(p.subject, 'New subject');

    // re-assigning a pitch moves it between clients' evaluation chains
    await patch(a.cookie, { clientId: maybank });
    const sent = async (id) => (await api(env, 'pitches', 'GET', { cookie: a.cookie })).body.pitches.filter((x) => x.clientId === id).length;
    assert.deepEqual([await sent(maybank), await sent(cimb)], [1, 0]);
    await patch(a.cookie, { clientId: cimb });
    assert.deepEqual([await sent(maybank), await sent(cimb)], [0, 1]);
});
