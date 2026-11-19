import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { api, makeEnv, signUp, site, load } from './helpers.js';

const SECRET = 'app-secret-0123456789abcdef';
const extra = { WHATSAPP_VERIFY_TOKEN: 'verify-me-please', WHATSAPP_APP_SECRET: SECRET };
const PNID = '109876543210987';

const sign = (raw) => 'sha256=' + crypto.createHmac('sha256', SECRET).update(raw).digest('hex');
const payload = (msgs, phoneNumberId = PNID, field = 'messages') => JSON.stringify({ entry: [{ changes: [{ field, value: { metadata: { phone_number_id: phoneNumberId, display_phone_number: '60123456789' }, contacts: [{ profile: { name: 'Siti' }, wa_id: '60123456789' }], [field === 'messages' ? 'messages' : 'message_echoes']: msgs } }] }] });
const text = (id, body, ts = Math.floor(Date.now() / 1000)) => ({ id, from: '60123456789', timestamp: String(ts), type: 'text', text: { body } });

async function hook(env, raw, signature = sign(raw)) {
    const m = await load('functions/webhooks/whatsapp.js');
    const request = new Request('https://app.example.com/webhooks/whatsapp', { method: 'POST', body: raw, headers: { 'X-Hub-Signature-256': signature } });
    const res = await m.onRequestPost({ request, env });
    return { status: res.status, body: await res.json().catch(() => null) };
}

async function setup(env, name = 'Maybank') {
    const u = await signUp(env, { orgName: 'Agency ' + name });
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site(name) });
    const conn = await api(env, 'whatsapp', 'POST', { cookie: u.cookie, body: { clientId: c.body.id, phoneNumberId: PNID, label: 'Support line' } });
    return { u, clientId: c.body.id, conn };
}

test('webhook: handshake needs the verify token, and the feature is off without secrets', async () => {
    const m = await load('functions/webhooks/whatsapp.js');
    const get = (env, q) => m.onRequestGet({ request: new Request('https://x.test/webhooks/whatsapp?' + q), env });
    assert.equal((await get(makeEnv(), 'hub.mode=subscribe&hub.verify_token=x&hub.challenge=1')).status, 404, 'off when not configured');
    const env = makeEnv({ extra });
    const ok = await get(env, 'hub.mode=subscribe&hub.verify_token=verify-me-please&hub.challenge=12345');
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), '12345');
    assert.equal((await get(env, 'hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1')).status, 403);
    assert.equal((await hook(makeEnv(), '{}')).status, 404);
});

test('webhook: a bad or missing signature is refused and nothing is stored', async () => {
    const env = makeEnv({ extra });
    await setup(env);
    const raw = payload([text('wamid.1', 'hello')]);
    assert.equal((await hook(env, raw, 'sha256=' + '0'.repeat(64))).status, 401);
    assert.equal((await hook(env, raw, '')).status, 401);
    assert.equal((await hook(env, raw + ' ', sign(raw))).status, 401, 'a body changed after signing fails');
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM wa_messages').get().n, 0);
});

test('connect: owner starts a pending connection; it only switches on with its pairing code', async () => {
    const env = makeEnv({ extra });
    const { u, clientId, conn } = await setup(env);
    assert.equal(conn.status, 200);
    assert.match(conn.body.pairingCode, /^PRVAIL-[0-9A-Z]{6}$/);

    // before pairing: messages are dropped, nothing is stored
    let r = await hook(env, payload([text('wamid.a', 'hello there')]));
    assert.equal(r.body.stored, 0);
    // the pairing message switches it on, and is not stored
    r = await hook(env, payload([text('wamid.b', `please start ${conn.body.pairingCode.toLowerCase()}`)]));
    assert.equal(r.body.activated, 1);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM wa_messages').get().n, 0);
    const list = (await api(env, 'whatsapp', 'GET', { cookie: u.cookie })).body;
    assert.equal(list.connections[0].status, 'active');
    assert.equal(list.connections[0].pairingCode, null);
    assert.equal(list.connections[0].clientId, clientId);
});

test('ingest: text and time only, no numbers or names, duplicates ignored, outbound recorded', async () => {
    const env = makeEnv({ extra });
    const { u, conn } = await setup(env);
    await hook(env, payload([text('wamid.p', conn.body.pairingCode)]));

    const raw = payload([
        text('wamid.1', 'Call me on +60 12-345 6789 or mail siti@example.com about my refund'),
        { id: 'wamid.2', from: '60111', timestamp: String(Math.floor(Date.now() / 1000)), type: 'image', image: { id: 'x' } },
        text('wamid.1', 'Call me on +60 12-345 6789 or mail siti@example.com about my refund'),
    ]);
    const r = await hook(env, raw);
    assert.equal(r.body.stored, 1, 'one text message; the image is skipped; the repeat is a duplicate');
    await hook(env, raw); // Meta retries deliveries
    const row = env.sql.prepare('SELECT * FROM wa_messages').get();
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM wa_messages').get().n, 1);
    // Check the text and the string columns only: the hashed id and the timestamps are random-looking digits and would match by chance.
    assert.ok(!/\+?60\d|siti|example\.com|wamid/i.test(row.text), 'no phone number, name or address in the text');
    assert.ok(![row.id, row.org_id, row.client_id, row.direction].some((v) => /wamid|siti/i.test(v)), 'no provider id or name in the id columns');
    assert.equal(row.id.length, 64, 'the id is a SHA-256 hash, not the provider message id');
    assert.deepEqual(Object.keys(row).sort(), ['audience', 'classified', 'client_id', 'direction', 'fetched_at', 'id', 'org_id', 'published_at', 'risk', 'risk_conf', 'sector', 'sentiment', 'text'], 'only these columns exist');
    assert.match(row.text, /Call me on \[number\] or mail \[email\] about my refund/);
    assert.equal(row.direction, 'inbound');

    await hook(env, payload([{ id: 'wamid.o', to: '60123456789', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'We have refunded you.' } }], PNID, 'smb_message_echoes'));
    assert.equal(env.sql.prepare("SELECT direction FROM wa_messages WHERE text LIKE 'We have%'").get().direction, 'outbound');

    const feed = (await api(env, 'whatsapp', 'GET', { cookie: u.cookie, qs: '?messages=1' })).body;
    assert.equal(feed.items.length, 2);
    assert.ok(feed.items.every((i) => !('phone' in i) && !('from' in i)));
});

test('tenant isolation: another organisation cannot see, change or take over a connection', async () => {
    const env = makeEnv({ extra });
    const a = await setup(env, 'ClientA');
    await hook(env, payload([text('wamid.p', a.conn.body.pairingCode)]));
    await hook(env, payload([text('wamid.1', 'private message for org A')]));

    const b = await signUp(env, { orgName: 'Rival' });
    const bc = await api(env, 'clients', 'POST', { cookie: b.cookie, body: site('Rival client') });
    const steal = await api(env, 'whatsapp', 'POST', { cookie: b.cookie, body: { clientId: bc.body.id, phoneNumberId: PNID } });
    assert.equal(steal.status, 409, 'the same phone number ID cannot be connected twice');
    assert.equal((await api(env, 'whatsapp', 'GET', { cookie: b.cookie })).body.connections.length, 0);
    assert.equal((await api(env, 'whatsapp', 'GET', { cookie: b.cookie, qs: '?messages=1' })).body.items.length, 0);
    assert.equal((await api(env, 'whatsapp', 'PATCH', { cookie: b.cookie, qs: '?id=' + a.conn.body.id, body: { includeInCoverage: false } })).status, 404);
    assert.equal((await api(env, 'whatsapp', 'DELETE', { cookie: b.cookie, qs: '?id=' + a.conn.body.id })).status, 404);
    const own = await api(env, 'whatsapp', 'POST', { cookie: b.cookie, body: { clientId: a.clientId, phoneNumberId: '555555555555' } });
    assert.equal(own.status, 400, "another organisation's client id is refused");
    assert.equal((await api(env, 'whatsapp', 'POST', { cookie: a.u.cookie, body: { clientId: a.clientId, phoneNumberId: '12ab' } })).status, 400, 'phone number ID must be digits');
});

test('coverage toggle stops storing; disconnect deletes the messages; both are audited', async () => {
    const env = makeEnv({ extra });
    const { u, conn } = await setup(env);
    await hook(env, payload([text('wamid.p', conn.body.pairingCode)]));
    await hook(env, payload([text('wamid.1', 'first')]));
    await api(env, 'whatsapp', 'PATCH', { cookie: u.cookie, qs: '?id=' + conn.body.id, body: { includeInCoverage: false } });
    await hook(env, payload([text('wamid.2', 'second')]));
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM wa_messages').get().n, 1, 'nothing new is stored while excluded');
    assert.equal((await api(env, 'whatsapp', 'GET', { cookie: u.cookie, qs: '?messages=1' })).body.items.length, 0, 'excluded messages are not shown');
    await api(env, 'whatsapp', 'DELETE', { cookie: u.cookie, qs: '?id=' + conn.body.id });
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM wa_messages').get().n, 0);
    const actions = env.sql.prepare('SELECT action FROM audit_log ORDER BY created_at').all().map((r) => r.action);
    for (const a of ['wa.connect', 'wa.activate', 'wa.ingest', 'wa.coverage', 'wa.disconnect']) assert.ok(actions.includes(a), 'audited: ' + a + ' in ' + actions);
});

test('connect is refused when the operator has not set the secrets', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const c = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Acme') });
    assert.equal((await api(env, 'whatsapp', 'POST', { cookie: u.cookie, body: { clientId: c.body.id, phoneNumberId: PNID } })).status, 503);
    assert.equal((await api(env, 'whatsapp', 'GET', { cookie: u.cookie })).body.serverConfigured, false);
});

test('risk: the classifier is conservative, and flags are advisory with an owner-set threshold', async () => {
    const { normalizeRisk } = await load('functions/_lib/risk.js');
    assert.deepEqual(normalizeRisk({ risk: 'banana', risk_confidence: 99 }), { risk: 'none', conf: 0 });
    assert.deepEqual(normalizeRisk({}), { risk: 'none', conf: 0 });
    assert.deepEqual(normalizeRisk({ risk: 'scam' }), { risk: 'scam', conf: 0 }, 'no confidence means it stays hidden');
    assert.deepEqual(normalizeRisk({ risk: 'scam', risk_confidence: 0.8 }), { risk: 'scam', conf: 80 });
    assert.deepEqual(normalizeRisk({ risk: 'hate_racial', risk_confidence: 250 }), { risk: 'hate_racial', conf: 100 });

    const prompts = [];
    const ai = { run: async (model, input) => {
        prompts.push(input.messages[1].content);
        return { response: JSON.stringify({ results: [
            { i: 0, sector: 'Banking & Finance', sentiment: 'Negative', audience: 'Consumers & Public', risk: 'scam', risk_confidence: 92 },
            { i: 1, sector: 'Other', sentiment: 'Neutral', audience: 'General public interest', risk: 'hate_racial', risk_confidence: 40 },
        ] }) };
    } };
    const env = makeEnv({ extra, ai });
    const { u, conn } = await setup(env);
    await hook(env, payload([text('wamid.p', conn.body.pairingCode)]));
    await hook(env, payload([text('wamid.1', 'You won RM5000, click this link and send your TAC'), text('wamid.2', 'some borderline message')]));
    const { tagWhatsApp } = await load('functions/_lib/whatsapp.js');
    assert.equal((await tagWhatsApp(env)).tagged, 2);
    assert.match(prompts[0], /If you are unsure, answer "none"/);
    assert.match(prompts[0], /ABOUT a scam/);

    env.sql.prepare("INSERT INTO items (id, title, url, source, published_at, fetched_at, classified, risk, risk_conf) VALUES ('n1','Fake bank SMS circulating','https://x.test/1','Src',?,?,1,'scam',75)").run(Math.floor(Date.now() / 1000), 1);

    const r = (await api(env, 'risk', 'GET', { cookie: u.cookie })).body;
    assert.equal(r.minConf, 60);
    assert.equal(r.totals.scam, 2, 'a news item and a WhatsApp message');
    assert.equal(r.totals.hate_racial, undefined, 'the 40% flag is below the default threshold, so it is not shown');
    assert.ok(r.items.every((i) => i.riskConf >= 60));
    assert.equal((await api(env, 'risk', 'PATCH', { cookie: u.cookie, body: { minConf: 30 } })).status, 200);
    assert.equal((await api(env, 'risk', 'GET', { cookie: u.cookie })).body.totals.hate_racial, 1);
    assert.equal((await api(env, 'risk', 'PATCH', { cookie: u.cookie, body: { minConf: 0 } })).status, 400);
    assert.ok(env.sql.prepare("SELECT 1 FROM audit_log WHERE action = 'risk.threshold'").get(), 'threshold change is audited');

    const csv = await (await load('functions/api/risk.js')).onRequestGet({ request: new Request('https://x.test/api/risk?format=csv'), env, data: { auth: { org: { id: u.orgId || env.sql.prepare('SELECT id FROM orgs').get().id, riskMinConf: 30 }, role: 'owner' } } });
    assert.match(csv.headers.get('Content-Type'), /text\/csv/);
    assert.match(await csv.text(), /Source,Flag,Confidence %/);

    const feed = (await api(env, 'feed', 'GET', { cookie: u.cookie, qs: '?risk=flagged' })).body;
    assert.deepEqual(feed.items.map((i) => i.id), ['n1']);
});

test('home state: stored per client, validated, audited, and filters the news feed', async () => {
    const env = makeEnv();
    const u = await signUp(env);
    const made = await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Sabah Tours', { homeState: 'Sabah' }) });
    assert.equal(made.status, 200);
    assert.equal((await api(env, 'clients', 'POST', { cookie: u.cookie, body: site('Bad State Co', { homeState: 'Atlantis' }) })).status, 400);
    const list = (await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients;
    assert.equal(list[0].homeState, 'Sabah');
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + made.body.id, body: { homeState: 'Sarawak' } })).status, 200);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + made.body.id, body: { homeState: 'Narnia' } })).status, 400);
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + made.body.id, body: { industry: 'Tourism & Hospitality' } })).status, 200);
    const log = env.sql.prepare("SELECT detail FROM audit_log WHERE action = 'client.update' ORDER BY created_at").all().map((r) => r.detail);
    assert.ok(log.some((d) => d.includes('home state: Sabah -> Sarawak')), 'home state change is audited with old and new value: ' + log);
    assert.ok(log.some((d) => d === 'industry'), 'other changes are audited by field name only');
    assert.equal((await api(env, 'clients', 'PATCH', { cookie: u.cookie, qs: '?id=' + made.body.id, body: { homeState: null } })).status, 200);
    assert.equal((await api(env, 'clients', 'GET', { cookie: u.cookie })).body.clients[0].homeState, null);

    const ins = env.sql.prepare('INSERT INTO items (id, title, url, source, published_at, fetched_at, classified) VALUES (?,?,?,?,?,?,1)');
    const now = Math.floor(Date.now() / 1000);
    ins.run('a', 'Sabah tourism arrivals rise', 'https://x.test/a', 'S', now, now);
    ins.run('b', 'Harga perak naik di pasaran', 'https://x.test/b', 'S', now - 1, now);          // "perak" = silver, not the state
    ins.run('c', 'Perak floods displace families', 'https://x.test/c', 'S', now - 2, now);
    ins.run('d', 'Nothing about states', 'https://x.test/d', 'S', now - 3, now);
    const ids = async (state) => (await api(env, 'feed', 'GET', { cookie: u.cookie, qs: '?state=' + encodeURIComponent(state) })).body.items.map((i) => i.id);
    assert.deepEqual(await ids('Sabah'), ['a']);
    assert.deepEqual(await ids('Perak'), ['c'], 'the whole-word, capitalised rule matches Insights: silver is not the state');
    assert.equal((await api(env, 'feed', 'GET', { cookie: u.cookie, qs: '?state=Atlantis' })).body.items.length, 4, 'an unknown state is ignored');
});

test('seed feeds: East Malaysia, Chinese and Tamil sources are present with no duplicate addresses', () => {
    // Feeds now live in D1 (migration 0022), not a hardcoded FEEDS list. The seed is the source of truth.
    const sql = readFileSync(new URL('../migrations/0022_feeds.sql', import.meta.url), 'utf8');
    const rows = [...sql.matchAll(/\('[^']*',\s*'([^']*)',\s*'(https?:\/\/[^']*)'/g)].map((m) => ({ name: m[1], url: m[2] }));
    assert.ok(rows.length >= 20, 'the seed lists the verified feeds');
    const names = rows.map((f) => f.name);
    for (const n of ['Sarawak Tribune', 'Malaysiakini 中文', 'Makkal Osai']) assert.ok(names.includes(n), n);
    assert.equal(new Set(rows.map((f) => f.url)).size, rows.length, 'no duplicate addresses');
});
