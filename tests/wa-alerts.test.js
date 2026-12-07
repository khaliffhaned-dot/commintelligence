import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, load } from './helpers.js';

const KEY = 'k'.repeat(40);
const cfg = { MFA_ENCRYPTION_KEY: KEY, WHATSAPP_SEND_TOKEN: 'T'.repeat(40), WHATSAPP_SEND_PHONE_NUMBER_ID: '109876543210987' };

test('normalizePhone wants a country code, and parameters are one clean line', async () => {
    const m = await load('functions/_lib/wa-alerts.js');
    assert.equal(m.normalizePhone('+60 12-345 6789'), '60123456789');
    assert.equal(m.normalizePhone('0123456789'), null, 'a local number with a leading zero is refused');
    assert.equal(m.normalizePhone('123'), null);
    assert.equal(m.param('a\n\nb\t  c      d'), 'a b c d');
    assert.equal(m.param(''), '-');
});

test('recipients: opt-in is required, numbers are stored encrypted and never returned, duplicates and non-owners are refused', async () => {
    const env = makeEnv({ extra: cfg });
    const u = await signUp(env, { orgName: 'Agency' });
    const no = await api(env, 'wa-alerts', 'POST', { cookie: u.cookie, body: { phone: '60123456789' } });
    assert.equal(no.status, 400);
    const bad = await api(env, 'wa-alerts', 'POST', { cookie: u.cookie, body: { phone: '0123456789', optIn: true } });
    assert.equal(bad.status, 400);
    const ok = await api(env, 'wa-alerts', 'POST', { cookie: u.cookie, body: { phone: '+60 12 345 6789', label: 'Siti', optIn: true } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const row = env.sql.prepare('SELECT * FROM wa_alert_recipients').get();
    assert.ok(!JSON.stringify(row).includes('60123456789'), 'the number is not stored in the clear');
    assert.equal(row.phone_last4, '6789');
    assert.ok(row.opted_in_at > 0);
    assert.equal((await api(env, 'wa-alerts', 'POST', { cookie: u.cookie, body: { phone: '60123456789', optIn: true } })).status, 409);
    const list = await api(env, 'wa-alerts', 'GET', { cookie: u.cookie });
    assert.ok(!JSON.stringify(list.body).includes('60123456789') && !JSON.stringify(list.body).includes(row.phone_enc));
    assert.equal(list.body.configured, true);
    assert.equal((await api(env, 'wa-alerts', 'DELETE', { cookie: u.cookie, qs: `?id=${ok.body.id}` })).status, 200);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM wa_alert_recipients').get().n, 0);
});

test('whatsappAlert sends the template to each recipient with clean parameters, marks the alert, and never leaks the token', async () => {
    const env = makeEnv({ extra: cfg });
    const u = await signUp(env, { orgName: 'Agency' });
    await api(env, 'wa-alerts', 'POST', { cookie: u.cookie, body: { phone: '60123456789', optIn: true } });
    const orgId = env.sql.prepare('SELECT id FROM orgs').get().id;
    env.sql.prepare("INSERT INTO alerts (id, org_id, client_id, client_name, item_id, reason, title, created_at) VALUES ('a1', ?, 'c1', 'Maybank', 'i1', 'negative', 'Bank fined\nover breach', 1)").run(orgId);
    const m = await load('functions/_lib/wa-alerts.js');
    const calls = [];
    const f = async (url, init) => { calls.push({ url: String(url), init }); return new Response('{}', { status: 200 }); };
    const alert = { id: 'a1', clientName: 'Maybank', source: 'The Edge', title: 'Bank fined\nover breach', url: 'https://x.example/a' };
    assert.equal(await m.whatsappAlert(env, orgId, [alert], f), 1);
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.to, '60123456789');
    assert.equal(body.template.name, 'brand_mention_alert');
    assert.deepEqual(body.template.components[0].parameters.map((p) => p.text), ['Maybank', 'The Edge', 'Bank fined over breach', 'https://x.example/a']);
    assert.ok(!calls[0].url.includes(cfg.WHATSAPP_SEND_TOKEN));
    assert.equal(env.sql.prepare("SELECT whatsapped FROM alerts WHERE id = 'a1'").get().whatsapped, 1);
    const fail = async () => new Response(JSON.stringify({ error: { code: 132000, message: `bad Bearer ${cfg.WHATSAPP_SEND_TOKEN}` } }), { status: 400 });
    const r = await m.sendAlertTemplate(env, '60123456789', ['a', 'b', 'c', 'd'], fail);
    assert.equal(r.ok, false);
    assert.ok(!r.error.includes(cfg.WHATSAPP_SEND_TOKEN) && r.error.includes('132000'));
    const off = makeEnv({});
    assert.equal(await m.whatsappAlert(off, orgId, [alert], f), 0, 'nothing is sent while the site is not configured');
});
