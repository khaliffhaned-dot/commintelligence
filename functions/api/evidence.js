import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { body, clip, cleanUrl, now } from '../_lib/workflow.js';
import { CASE_EVIDENCE_KINDS } from '../_lib/cases.js';

// Evidence log for a Verify case (a claim check). Entries are added and never edited or removed: a case's record only grows.
// GET  /api/evidence?kind=claim&id=<claim check id>  -> { entries } oldest first
// POST /api/evidence { subjectKind: 'claim', subjectId, kind: note|source|file|screenshot, text?, url?, sha256?, filename? }
// A file's SHA-256 is worked out in the analyst's own browser. It identifies the file; it does not prove where the file came from or that it is real.
const KINDS = ['note', 'source', 'file', 'screenshot', ...CASE_EVIDENCE_KINDS];
const SUBJECTS = { claim: 'claim_checks', case: 'verification_cases' };
const MAX_ENTRIES = 200;

async function exists(env, orgId, kind, id) {
    const table = SUBJECTS[kind];
    return !!table && !!id && !!(await env.DB.prepare(`SELECT 1 AS ok FROM ${table} WHERE id = ? AND org_id = ?`).bind(String(id), orgId).first());
}

export async function onRequestGet({ request, env, data }) {
    const q = new URL(request.url).searchParams, orgId = data.auth.org.id;
    if (!(await exists(env, orgId, q.get('kind'), q.get('id')))) return json({ error: 'Not found.' }, 404);
    const { results } = await env.DB.prepare(
        'SELECT id, kind, text, url, sha256, filename, author_name AS authorName, created_at AS createdAt FROM evidence_entries WHERE org_id = ? AND subject_kind = ? AND subject_id = ? ORDER BY created_at ASC LIMIT ?',
    ).bind(orgId, q.get('kind'), q.get('id'), MAX_ENTRIES).all();
    return json({ entries: results, note: 'Entries cannot be edited or removed. A hash identifies a file; it does not prove its origin.' }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    if (!(await exists(env, orgId, b.subjectKind, b.subjectId))) return json({ error: 'Not found.' }, 404);
    if (!KINDS.includes(b.kind)) return json({ error: 'Choose what this is: a note, a source, a file or a screenshot.' }, 400);
    const text = clip(b.text, 2000) || null, url = cleanUrl(b.url), filename = clip(b.filename, 200) || null;
    const sha = /^[0-9a-f]{64}$/i.test(String(b.sha256 || '')) ? String(b.sha256).toLowerCase() : null;
    if (!text && !url && !sha) return json({ error: 'Add some text, a link or a file.' }, 400);
    if ((b.kind === 'file' || b.kind === 'screenshot' || b.kind === 'file_integrity') && !sha) return json({ error: 'Choose the file so its hash can be recorded.' }, 400);
    if (b.kind === 'independent_source' && !url) return json({ error: 'An independent source needs a link, so someone else can check it.' }, 400);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM evidence_entries WHERE org_id = ? AND subject_kind = ? AND subject_id = ?').bind(orgId, b.subjectKind, String(b.subjectId)).first();
    if (n.n >= MAX_ENTRIES) return json({ error: 'This case has reached its limit of entries.' }, 400);
    const id = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO evidence_entries (id, org_id, subject_kind, subject_id, kind, text, url, sha256, filename, author_id, author_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, b.subjectKind, String(b.subjectId), b.kind, text, url, sha, filename, data.auth.user.id, data.auth.user.name || data.auth.user.email, now()).run();
    if (b.subjectKind === 'case') await env.DB.prepare('UPDATE verification_cases SET updated_at = ? WHERE id = ? AND org_id = ?').bind(now(), String(b.subjectId), orgId).run();
    await auditAs(env, data, request, 'evidence.add', id, `${b.kind} on ${b.subjectKind} ${String(b.subjectId).slice(0, 12)}`);
    return json({ ok: true, id });
}
