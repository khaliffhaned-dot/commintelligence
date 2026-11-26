import test from 'node:test';
import assert from 'node:assert/strict';
import { api, makeEnv, signUp, load } from './helpers.js';
import { sniffMediaType, cleanFileName, MEDIA_LIMITS } from '../functions/_lib/mediakit.js';
import { isPdf } from '../functions/_lib/imagetype.js';

/** An in-memory R2 with the calls the media kit uses. */
function fakeR2() {
    const store = new Map();
    return {
        store,
        put: async (k, v) => { store.set(k, v); },
        get: async (k) => (store.has(k) ? { body: store.get(k) } : null),
        delete: async (keys) => { for (const k of [].concat(keys)) store.delete(k); },
        list: async ({ prefix }) => ({ objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, size: 1, uploaded: new Date() })), truncated: false }),
    };
}

const PNG = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const JPEG = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PDF = () => new TextEncoder().encode('%PDF-1.7\n1 0 obj << >> endobj\n%%EOF');
const SVG = () => new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const HTML = () => new TextEncoder().encode('<!doctype html><html><script>alert(1)</script></html>');

const form = (bytes, name, extra = {}) => {
    const fd = new FormData();
    fd.append('file', new Blob([bytes], { type: 'image/jpeg' }), name); // the browser's claim is deliberately wrong for most of these
    for (const [k, v] of Object.entries(extra)) fd.append(k, v);
    return fd;
};
const upload = (env, cookie, bytes, name, extra) => api(env, 'media-kit', 'POST', { cookie, formData: form(bytes, name, extra) });

const pub = async (env, path, headers = {}) => {
    const mod = await load('functions/n/[[path]].js');
    const res = await mod.onRequestGet({ request: new Request('https://app.example.com/n/' + path, { headers }), env, params: { path: path.split('/') } });
    return { status: res.status, headers: res.headers, text: await res.text() };
};

async function setup() {
    const REPORTS = fakeR2();
    const env = makeEnv({ extra: { REPORTS } });
    const owner = await signUp(env, { orgName: 'Alpha Comms' });
    return { env, REPORTS, owner };
}

test('media kit: the type comes from the bytes; a renamed or unsupported file is refused', async () => {
    const { env, REPORTS, owner } = await setup();
    assert.equal(sniffMediaType(PNG()), 'image/png');
    assert.equal(sniffMediaType(PDF()), 'application/pdf');
    assert.equal(sniffMediaType(SVG()), 'image/svg+xml');
    assert.equal(sniffMediaType(HTML()), null);
    assert.equal(sniffMediaType(new TextEncoder().encode('GIF89a......')), null, 'GIF is a real image but not accepted');
    assert.ok(isPdf(PDF()) && !isPdf(PNG()));

    assert.equal((await upload(env, owner.cookie, HTML(), 'photo.jpg')).status, 415, 'an HTML page renamed to .jpg');
    const mismatch = await upload(env, owner.cookie, PNG(), 'factsheet.pdf');
    assert.equal(mismatch.status, 415, 'a PNG pretending to be a PDF');
    assert.match(mismatch.body.error, /really a PNG image/);
    assert.equal(REPORTS.store.size, 0, 'nothing refused is stored');

    const ok = await upload(env, owner.cookie, PNG(), '../../etc/Logo "main".PNG', { caption: '  Our  logo  ' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.file.contentType, 'image/png', 'from the bytes, not the browser\'s image/jpeg');
    assert.equal(ok.body.file.name, 'Logo main.png', 'no path or quote characters, and a lower-case extension');
    assert.equal(ok.body.file.caption, 'Our logo');
    assert.match(ok.body.file.sha256, /^[0-9a-f]{64}$/);
    assert.ok(REPORTS.store.has(`${owner.org.id}/media/${ok.body.file.id}`), 'stored under the organisation\'s own media area');
    assert.equal(cleanFileName('report', 'application/pdf').name, 'report.pdf', 'a missing extension is added');
});

test('media kit: size, total and count limits', async () => {
    const { env, owner } = await setup();
    const big = new Uint8Array(MEDIA_LIMITS.fileBytes + 1); big.set(JPEG());
    assert.equal((await upload(env, owner.cookie, big, 'big.jpg')).status, 413);
    assert.equal((await upload(env, owner.cookie, new Uint8Array(0), 'empty.jpg')).status, 400);

    const orgId = owner.org.id;
    const seed = (n, size) => { for (let i = 0; i < n; i++) env.sql.prepare("INSERT INTO media_files (id, org_id, file_name, content_type, size, sha256, created_at, updated_at) VALUES (?, ?, 'x.png', 'image/png', ?, 'h', 1, 1)").run(`seed-${size}-${i}`, orgId, size); };
    seed(1, MEDIA_LIMITS.orgBytes - 5);
    const full = await upload(env, owner.cookie, JPEG(), 'one-more.jpg');
    assert.equal(full.status, 409, 'over the organisation total');
    assert.match(full.body.error, /200 MB/);
    env.sql.prepare('DELETE FROM media_files WHERE org_id = ?').run(orgId);
    seed(MEDIA_LIMITS.files, 10);
    assert.equal((await upload(env, owner.cookie, JPEG(), 'one-more.jpg')).status, 409, 'over the file count');
});

test('media kit: members upload and edit, only owners delete, viewers only read', async () => {
    const { env, REPORTS, owner } = await setup();
    const made = (await upload(env, owner.cookie, PDF(), 'facts.pdf')).body.file;
    env.sql.prepare("UPDATE memberships SET role = 'member' WHERE org_id = ?").run(owner.org.id);
    assert.equal((await upload(env, owner.cookie, JPEG(), 'member.jpg')).status, 200, 'a member uploads');
    assert.equal((await api(env, 'media-kit', 'PATCH', { cookie: owner.cookie, qs: '?id=' + made.id, body: { name: 'Fact sheet 2026', caption: 'Key figures' } })).body.name, 'Fact sheet 2026.pdf');
    assert.equal((await api(env, 'media-kit', 'PATCH', { cookie: owner.cookie, qs: '?id=' + made.id, body: { name: 'facts.exe' } })).status, 400);
    assert.equal((await api(env, 'media-kit', 'DELETE', { cookie: owner.cookie, qs: '?id=' + made.id })).status, 403, 'a member cannot delete');

    env.sql.prepare("UPDATE memberships SET role = 'viewer' WHERE org_id = ?").run(owner.org.id);
    const asViewer = await upload(env, owner.cookie, JPEG(), 'viewer.jpg');
    assert.equal(asViewer.status, 403);
    assert.equal(asViewer.body.code, 'read_only');
    assert.equal((await api(env, 'media-kit', 'PATCH', { cookie: owner.cookie, qs: '?id=' + made.id, body: { caption: 'x' } })).status, 403);
    const list = await api(env, 'media-kit', 'GET', { cookie: owner.cookie });
    assert.equal(list.status, 200, 'a viewer can read');
    assert.equal(list.body.files.length, 2);
    assert.equal(list.body.canDelete, false);

    env.sql.prepare("UPDATE memberships SET role = 'owner' WHERE org_id = ?").run(owner.org.id);
    assert.equal((await api(env, 'media-kit', 'DELETE', { cookie: owner.cookie, qs: '?id=' + made.id })).status, 200);
    assert.ok(!REPORTS.store.has(`${owner.org.id}/media/${made.id}`), 'the stored file is removed');
    assert.ok(env.sql.prepare("SELECT 1 FROM audit_log WHERE org_id = ? AND action = 'media.delete'").get(owner.org.id), 'deletion is audited');
});

test('media kit: another organisation cannot list, read, change or delete the files', async () => {
    const { env, REPORTS, owner } = await setup();
    const other = await signUp(env, { orgName: 'Beta Comms' });
    const f = (await upload(env, owner.cookie, PNG(), 'alpha-secret.png', { caption: 'ALPHA-ONLY' })).body.file;
    const list = await api(env, 'media-kit', 'GET', { cookie: other.cookie });
    assert.equal(list.body.files.length, 0);
    assert.ok(!JSON.stringify(list.body).includes('ALPHA-ONLY'));
    assert.equal((await api(env, 'media-kit', 'GET', { cookie: other.cookie, qs: '?file=' + f.id })).status, 404, 'cannot read the bytes');
    assert.equal((await api(env, 'media-kit', 'PATCH', { cookie: other.cookie, qs: '?id=' + f.id, body: { caption: 'hacked' } })).status, 404);
    assert.equal((await api(env, 'media-kit', 'DELETE', { cookie: other.cookie, qs: '?id=' + f.id })).status, 404);
    assert.ok(REPORTS.store.has(`${owner.org.id}/media/${f.id}`));
    assert.equal(env.sql.prepare('SELECT caption FROM media_files WHERE id = ?').get(f.id).caption, 'ALPHA-ONLY');
    // attaching to another organisation's release is refused
    const post = (await api(env, 'newsroom', 'POST', { cookie: owner.cookie, body: { title: 'Alpha news', body: 'Text' } })).body;
    assert.equal((await upload(env, other.cookie, PNG(), 'b.png', { postId: post.id })).status, 404);
    // the owner's own read works
    assert.equal((await api(env, 'media-kit', 'GET', { cookie: owner.cookie, qs: '?file=' + f.id })).status, 200);
});

test('media kit public: served only for an existing newsroom, with safe headers; release files only once published', async () => {
    const { env, owner } = await setup();
    const logo = (await upload(env, owner.cookie, PNG(), 'logo.png', { caption: 'Primary <logo>' })).body.file;
    const vector = (await upload(env, owner.cookie, SVG(), 'logo.svg')).body.file;
    const sheet = (await upload(env, owner.cookie, PDF(), 'facts.pdf')).body.file;
    assert.equal((await pub(env, `alpha/media/${logo.id}`)).status, 404, 'no newsroom yet: nothing is public');

    await api(env, 'newsroom', 'PUT', { cookie: owner.cookie, body: { slug: 'alpha', name: 'Alpha' } });
    const png = await pub(env, `alpha/media/${logo.id}`);
    assert.equal(png.status, 200);
    assert.equal(png.headers.get('Content-Type'), 'image/png');
    assert.match(png.headers.get('Content-Disposition'), /^inline; filename="logo.png"/);
    assert.equal(png.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.match(png.headers.get('Cache-Control'), /public, max-age=3600/);
    assert.match(png.headers.get('Content-Security-Policy'), /sandbox/);
    assert.equal(png.headers.get('ETag'), `"${logo.sha256}"`);
    assert.equal((await pub(env, `alpha/media/${logo.id}`, { 'If-None-Match': `"${logo.sha256}"` })).status, 304);
    assert.match((await pub(env, `alpha/media/${vector.id}`)).headers.get('Content-Disposition'), /^attachment;/, 'SVG is never inline');
    const pdf = await pub(env, `alpha/media/${sheet.id}`);
    assert.equal(pdf.headers.get('Content-Type'), 'application/pdf');
    assert.match(pdf.headers.get('Content-Disposition'), /^attachment;/);

    const index = await pub(env, 'alpha');
    assert.match(index.text, /<h2>Media kit<\/h2>/);
    assert.match(index.text, new RegExp(`/n/alpha/media/${logo.id}`));
    assert.match(index.text, /Primary &lt;logo&gt;/, 'captions are escaped');
    assert.match(index.text, /PDF document, \d+ bytes/);

    // another newsroom's address cannot serve Alpha's file
    const beta = await signUp(env, { orgName: 'Beta' });
    await api(env, 'newsroom', 'PUT', { cookie: beta.cookie, body: { slug: 'beta', name: 'Beta' } });
    assert.equal((await pub(env, `beta/media/${logo.id}`)).status, 404);
    assert.equal((await pub(env, 'alpha/media/not-an-id')).status, 404);
    assert.equal((await pub(env, 'alpha/other/' + logo.id)).status, 404);

    // a file attached to a draft release is not public until the release is
    const post = (await api(env, 'newsroom', 'POST', { cookie: owner.cookie, body: { title: 'Penang office', body: 'Text' } })).body;
    const photo = (await upload(env, owner.cookie, JPEG(), 'embargoed.jpg', { postId: post.id, caption: 'EMBARGOED' })).body.file;
    assert.equal((await pub(env, `alpha/media/${photo.id}`)).status, 404);
    assert.doesNotMatch((await pub(env, 'alpha')).text, /EMBARGOED/);
    await api(env, 'newsroom', 'PATCH', { cookie: owner.cookie, qs: '?id=' + post.id, body: { action: 'publish' } });
    assert.equal((await pub(env, `alpha/media/${photo.id}`)).status, 200);
    const page = await pub(env, 'alpha/penang-office');
    assert.match(page.text, /Photos and files/);
    assert.match(page.text, /EMBARGOED/);
    assert.doesNotMatch((await pub(env, 'alpha')).text, /EMBARGOED/, 'release files stay with their release');
    // deleting the release does not make its files public in the general kit
    await api(env, 'newsroom', 'DELETE', { cookie: owner.cookie, qs: '?id=' + post.id });
    assert.equal((await pub(env, `alpha/media/${photo.id}`)).status, 404);
});

test('media kit: deleting the organisation removes its file rows and stored objects, and only its own', async () => {
    const { env, REPORTS, owner } = await setup();
    const other = await signUp(env, { orgName: 'Beta Comms' });
    await upload(env, owner.cookie, PNG(), 'a.png');
    await upload(env, owner.cookie, PDF(), 'a.pdf');
    const keep = (await upload(env, other.cookie, PNG(), 'b.png')).body.file;
    const exported = await api(env, 'org-data', 'GET', { cookie: owner.cookie });
    assert.equal(exported.body.media_files.length, 2, 'the export includes the media kit');

    const del = await api(env, 'org-data', 'DELETE', { cookie: owner.cookie, body: { confirmName: 'Alpha Comms', password: owner.password } });
    assert.equal(del.status, 200);
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM media_files WHERE org_id = ?').get(owner.org.id).n, 0);
    assert.equal([...REPORTS.store.keys()].filter((k) => k.startsWith(owner.org.id + '/')).length, 0);
    assert.ok(REPORTS.store.has(`${other.org.id}/media/${keep.id}`), 'the other organisation keeps its file');
    assert.equal(env.sql.prepare('SELECT COUNT(*) AS n FROM media_files WHERE org_id = ?').get(other.org.id).n, 1);
});
