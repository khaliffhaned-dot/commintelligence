import { json, validEmailOrEmpty } from '../_lib/outreach.js';
import { allowAttempt } from '../_lib/auth.js';
import { auditAs } from '../_lib/audit.js';
import { MAX_CSV_CHARS, parseCsv, rowsToContacts } from '../_lib/csv.js';

const MAX_CONTACTS = 1000; // per organisation
const IMPORTS_PER_HOUR = 20;

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const fields = (b) => ({ name: clip(b.name, 120), outlet: clip(b.outlet, 120), email: clip(b.email, 254).toLowerCase(), beat: clip(b.beat, 120), notes: String(b.notes ?? '').trim().slice(0, 1000) });
// Where the contact came from, and the details a pitch needs. A source URL must be a web address.
const provenance = (b, cur = {}) => {
    const pick = (k, col, n) => (b[k] !== undefined ? clip(b[k], n) || null : cur[col] ?? null);
    let sourceUrl = cur.source_url ?? null;
    if (b.sourceUrl !== undefined) {
        const s = clip(b.sourceUrl, 1000);
        if (!s) sourceUrl = null;
        else { try { const u = new URL(s); if (!/^https?:$/.test(u.protocol)) throw 0; sourceUrl = u.href; } catch { return { error: 'The source link must be a web address (https://...).' }; } }
    }
    return { v: { sourceNote: pick('sourceNote', 'source_note', 300), sourceUrl, languages: pick('languages', 'languages', 80), location: pick('location', 'location', 120),
        doNotContact: b.doNotContact !== undefined ? (b.doNotContact ? 1 : 0) : cur.do_not_contact ?? 0 } };
};
const dupKey = (c) => (c.email ? `e:${c.email}` : `n:${c.name.toLowerCase()}|${(c.outlet || '').toLowerCase()}`);

// GET    /api/contacts                 -> this organisation's media list
// POST   /api/contacts                 { name, outlet?, email?, beat?, notes? }
// POST   /api/contacts                 { csv, dryRun? }     -> import from CSV text. dryRun returns a preview and writes nothing.
// PATCH  /api/contacts?id=...          { name?, outlet?, email?, beat?, notes? }
// DELETE /api/contacts?id=...          (also detaches the contact from its pitches)
export async function onRequestGet({ env, data }) {
    const { results } = await env.DB.prepare(
        `SELECT c.id, c.name, c.outlet, c.email, c.beat, c.notes, c.created_at AS createdAt,
                c.source_note AS sourceNote, c.source_url AS sourceUrl, c.languages, c.location, c.do_not_contact AS doNotContact,
                c.verified_at AS verifiedAt, (SELECT u.name FROM users u WHERE u.id = c.verified_by) AS verifiedByName,
                (SELECT COUNT(*) FROM pitches p WHERE p.contact_id = c.id AND p.org_id = c.org_id) AS pitches,
                (SELECT COUNT(*) FROM pitches p WHERE p.contact_id = c.id AND p.org_id = c.org_id AND p.status = 'Covered') AS covered
         FROM contacts c WHERE c.org_id = ? ORDER BY c.name COLLATE NOCASE LIMIT ?`,
    ).bind(data.auth.org.id, MAX_CONTACTS).all();
    return json({ contacts: results, max: MAX_CONTACTS }, 200, { 'Cache-Control': 'no-store' });
}

/** CSV import: reads the file, decides row by row what would be added or skipped (and why), and writes only when not a dry run. */
async function importCsv({ request, env, data, b }) {
    const orgId = data.auth.org.id;
    if (typeof b.csv !== 'string') return json({ error: 'Send the CSV text in "csv".' }, 400);
    if (b.csv.length > MAX_CSV_CHARS) return json({ error: 'That file is too large (limit about 500 KB).' }, 413);
    const dryRun = b.dryRun !== false; // writing must be asked for explicitly
    if (!dryRun && !(await allowAttempt(env, `contact-import:${orgId}`, IMPORTS_PER_HOUR, 3600))) return json({ error: 'Too many imports. Try again later.' }, 429);

    const parsed = parseCsv(b.csv);
    if (parsed.error) return json({ error: parsed.error }, 400);
    const mapped = rowsToContacts(parsed.rows);
    if (mapped.error) return json({ error: mapped.error }, 400);

    const existing = (await env.DB.prepare('SELECT name, outlet, email FROM contacts WHERE org_id = ?').bind(orgId).all()).results;
    const seen = new Set(existing.map((c) => dupKey({ name: String(c.name).toLowerCase(), outlet: c.outlet || '', email: c.email || '' })));
    let room = MAX_CONTACTS - existing.length;
    const skipped = { invalid: 0, duplicate: 0, overLimit: 0 };
    const rows = [], toAdd = [];
    for (const r of mapped.records) {
        const c = { ...fields(r), row: r.row };
        let reason = null;
        if (!c.name) reason = 'No name';
        else if (!validEmailOrEmpty(c.email)) reason = 'The email address is not valid';
        else if (seen.has(dupKey(c))) reason = c.email ? 'Already in your list (same email)' : 'Already in your list (same name and outlet)';
        else if (room <= 0) reason = `Over the ${MAX_CONTACTS}-contact limit`;
        if (reason) { skipped[reason.startsWith('No name') || reason.startsWith('The email') ? 'invalid' : reason.startsWith('Over') ? 'overLimit' : 'duplicate']++; }
        else { toAdd.push(c); seen.add(dupKey(c)); room--; }
        if (rows.length < 30) rows.push({ row: c.row, status: reason ? 'skip' : 'add', reason, name: c.name, outlet: c.outlet, email: c.email });
    }
    const summary = { columns: mapped.labels, ignoredColumns: mapped.ignored, total: mapped.records.length, willAdd: toAdd.length, skipped, rows };
    if (dryRun) return json({ ok: true, dryRun: true, ...summary }, 200, { 'Cache-Control': 'no-store' });

    const now = Math.floor(Date.now() / 1000);
    const stmt = env.DB.prepare('INSERT INTO contacts (id, org_id, name, outlet, email, beat, notes, created_at) VALUES (?,?,?,?,?,?,?,?)');
    for (let i = 0; i < toAdd.length; i += 50) {
        await env.DB.batch(toAdd.slice(i, i + 50).map((c) => stmt.bind(crypto.randomUUID(), orgId, c.name, c.outlet || null, c.email || null, c.beat || null, c.notes || null, now)));
    }
    await auditAs(env, data, request, 'contacts.import', 'media list', `${toAdd.length} contacts added`);
    return json({ ok: true, dryRun: false, added: toAdd.length, ...summary, rows: undefined });
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    if (b.csv !== undefined) return importCsv({ request, env, data, b });

    const { name, outlet, email, beat, notes } = fields(b);
    if (!name) return json({ error: 'Enter the contact\'s name.' }, 400);
    if (!validEmailOrEmpty(email)) return json({ error: 'Enter a valid email address or leave it blank.' }, 400);

    const orgId = data.auth.org.id;
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM contacts WHERE org_id = ?').bind(orgId).first();
    if (count.n >= MAX_CONTACTS) return json({ error: `Limit of ${MAX_CONTACTS} contacts reached.` }, 400);
    if (email) {
        const dup = await env.DB.prepare('SELECT id FROM contacts WHERE org_id = ? AND email = ?').bind(orgId, email).first();
        if (dup) return json({ error: 'A contact with this email is already in your list.' }, 409);
    }

    const p = provenance(b); if (p.error) return json({ error: p.error }, 400);
    const id = crypto.randomUUID(), now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('INSERT INTO contacts (id, org_id, name, outlet, email, beat, notes, created_at, source_note, source_url, languages, location, do_not_contact, verified_at, verified_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, name, outlet || null, email || null, beat || null, notes || null, now, p.v.sourceNote, p.v.sourceUrl, p.v.languages, p.v.location, p.v.doNotContact,
            b.verified ? now : null, b.verified ? data.auth.user.id : null).run();
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const cur = await env.DB.prepare('SELECT * FROM contacts WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!cur) return json({ error: 'Not found.' }, 404);

    const f = fields({ name: b.name ?? cur.name, outlet: b.outlet ?? cur.outlet, email: b.email ?? cur.email, beat: b.beat ?? cur.beat, notes: b.notes ?? cur.notes });
    if (!f.name) return json({ error: 'Enter the contact\'s name.' }, 400);
    if (!validEmailOrEmpty(f.email)) return json({ error: 'Enter a valid email address or leave it blank.' }, 400);
    if (f.email && f.email !== cur.email) {
        const dup = await env.DB.prepare('SELECT id FROM contacts WHERE org_id = ? AND email = ? AND id != ?').bind(orgId, f.email, id).first();
        if (dup) return json({ error: 'Another contact with this email is already in your list.' }, 409);
    }
    const p = provenance(b, cur); if (p.error) return json({ error: p.error }, 400);
    // { verify: true } records that this person checked the details today.
    const now = Math.floor(Date.now() / 1000);
    const verifiedAt = b.verify === true ? now : cur.verified_at ?? null;
    const verifiedBy = b.verify === true ? data.auth.user.id : cur.verified_by ?? null;
    await env.DB.prepare('UPDATE contacts SET name = ?, outlet = ?, email = ?, beat = ?, notes = ?, source_note = ?, source_url = ?, languages = ?, location = ?, do_not_contact = ?, verified_at = ?, verified_by = ? WHERE id = ? AND org_id = ?')
        .bind(f.name, f.outlet || null, f.email || null, f.beat || null, f.notes || null, p.v.sourceNote, p.v.sourceUrl, p.v.languages, p.v.location, p.v.doNotContact, verifiedAt, verifiedBy, id, orgId).run();
    return json({ ok: true, verifiedAt });
}

export async function onRequestDelete({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const orgId = data.auth.org.id;
    const res = await env.DB.prepare('DELETE FROM contacts WHERE id = ? AND org_id = ?').bind(id, orgId).run();
    if (!res.meta || !res.meta.changes) return json({ error: 'Not found.' }, 404);
    await env.DB.prepare('UPDATE pitches SET contact_id = NULL WHERE contact_id = ? AND org_id = ?').bind(id, orgId).run();
    return json({ ok: true });
}
