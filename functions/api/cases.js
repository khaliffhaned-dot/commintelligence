import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { body, clip, cleanUrl, now } from '../_lib/workflow.js';
import { LANGUAGES, MEDIA_TYPES, STATUSES, STRENGTHS, assess } from '../_lib/cases.js';

// Verify case files: a piece of media put through a recorded review. Evidence lives in /api/evidence (subject kind "case") and is never edited.
// GET   /api/cases[?status=]        -> { cases } newest activity first, with counts of evidence and of independent sources
// GET   /api/cases?id=              -> { case, entries }
// POST  /api/cases { title, mediaType, sourceName?, sourceUrl?, capturedAt?, claimText?, excerpt?, language?, claimCheckId? }
// PATCH /api/cases?id= { ...fields }  or  { status, evidenceStrength, conclusionNote }   (corroborated or disputed needs an independent source)
// The platform records the URL a person gives; it does not fetch it, store the media or prove its origin.
const MAX_CASES = 1000;

const shape = (r) => ({
    id: r.id, title: r.title, mediaType: r.media_type, sourceName: r.source_name, sourceUrl: r.source_url, capturedAt: r.captured_at, claimText: r.claim_text, excerpt: r.excerpt,
    language: r.language, status: r.status, evidenceStrength: r.evidence_strength, conclusionNote: r.conclusion_note, claimCheckId: r.claim_check_id,
    createdByName: r.created_by_name, createdAt: r.created_at, updatedAt: r.updated_at, reviewedAt: r.reviewed_at,
    ...(r.evidence_count !== undefined ? { evidenceCount: r.evidence_count, independentSources: r.independent_sources } : {}),
});
const COUNTS = `(SELECT COUNT(*) FROM evidence_entries e WHERE e.org_id = c.org_id AND e.subject_kind = 'case' AND e.subject_id = c.id) AS evidence_count,
                (SELECT COUNT(*) FROM evidence_entries e WHERE e.org_id = c.org_id AND e.subject_kind = 'case' AND e.subject_id = c.id AND e.kind = 'independent_source') AS independent_sources`;

export async function onRequestGet({ request, env, data }) {
    const q = new URL(request.url).searchParams, orgId = data.auth.org.id;
    if (q.get('id')) {
        const r = await env.DB.prepare(`SELECT c.*, ${COUNTS} FROM verification_cases c WHERE c.id = ? AND c.org_id = ?`).bind(q.get('id'), orgId).first();
        if (!r) return json({ error: 'Not found.' }, 404);
        const { results } = await env.DB.prepare('SELECT id, kind, text, url, sha256, filename, author_name AS authorName, created_at AS createdAt FROM evidence_entries WHERE org_id = ? AND subject_kind = ? AND subject_id = ? ORDER BY created_at ASC LIMIT 200').bind(orgId, 'case', r.id).all();
        return json({ case: shape(r), entries: results }, 200, { 'Cache-Control': 'no-store' });
    }
    const status = STATUSES.includes(q.get('status')) ? q.get('status') : null;
    const { results } = await env.DB.prepare(`SELECT c.*, ${COUNTS} FROM verification_cases c WHERE c.org_id = ? ${status ? 'AND c.status = ?' : ''} ORDER BY c.updated_at DESC LIMIT 200`).bind(...(status ? [orgId, status] : [orgId])).all();
    return json({ cases: results.map(shape), note: 'A case file is a record of a review. It is not forensic authentication: the platform records the references you give and does not fetch them.' }, 200, { 'Cache-Control': 'no-store' });
}

function fields(b, existing = null) {
    const cur = existing || { title: '', media_type: null, language: 'unknown', source_url: null, captured_at: null };
    const out = {};
    const title = b.title !== undefined ? clip(b.title, 200) : cur.title;
    if (!title || title.length < 2) return { error: 'Give the case a title.' };
    const mediaType = b.mediaType !== undefined ? b.mediaType : cur.media_type;
    if (!MEDIA_TYPES.includes(mediaType)) return { error: 'Choose what kind of media this is.' };
    const language = b.language !== undefined ? b.language : cur.language;
    if (!LANGUAGES.includes(language)) return { error: 'Unknown language.' };
    let sourceUrl = cur.source_url;
    if (b.sourceUrl !== undefined) { sourceUrl = cleanUrl(b.sourceUrl); if (b.sourceUrl && !sourceUrl) return { error: 'Use an http or https link.' }; }
    let capturedAt = cur.captured_at;
    if (b.capturedAt !== undefined) { capturedAt = b.capturedAt ? String(b.capturedAt).slice(0, 25) : null; if (capturedAt && Number.isNaN(Date.parse(capturedAt))) return { error: 'That capture date is not valid.' }; }
    Object.assign(out, { title, mediaType, language, sourceUrl, capturedAt,
        sourceName: b.sourceName !== undefined ? clip(b.sourceName, 150) || null : cur.source_name ?? null,
        claimText: b.claimText !== undefined ? clip(b.claimText, 2000) || null : cur.claim_text ?? null,
        excerpt: b.excerpt !== undefined ? clip(b.excerpt, 500) || null : cur.excerpt ?? null });
    return { v: out };
}

export async function onRequestPost({ request, env, data }) {
    const { b, error } = await body(request); if (error) return error;
    const orgId = data.auth.org.id;
    const { v, error: bad } = fields(b); if (bad) return json({ error: bad }, 400);
    let claimCheckId = null;
    if (b.claimCheckId) {
        if (!(await env.DB.prepare('SELECT 1 AS ok FROM claim_checks WHERE id = ? AND org_id = ?').bind(String(b.claimCheckId), orgId).first())) return json({ error: 'That Claim Check was not found.' }, 404);
        claimCheckId = String(b.claimCheckId);
    }
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM verification_cases WHERE org_id = ?').bind(orgId).first();
    if (n.n >= MAX_CASES) return json({ error: 'This organisation has reached its limit of case files.' }, 400);
    const id = crypto.randomUUID(), t = now();
    await env.DB.prepare('INSERT INTO verification_cases (id, org_id, claim_check_id, title, media_type, source_name, source_url, captured_at, claim_text, excerpt, language, created_by, created_by_name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, claimCheckId, v.title, v.mediaType, v.sourceName, v.sourceUrl, v.capturedAt, v.claimText, v.excerpt, v.language, data.auth.user.id, data.auth.user.name || data.auth.user.email, t, t).run();
    await auditAs(env, data, request, 'verification_case.create', id, v.title.slice(0, 120));
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id') || '', orgId = data.auth.org.id;
    const { b, error } = await body(request); if (error) return error;
    const cur = await env.DB.prepare(`SELECT c.*, ${COUNTS} FROM verification_cases c WHERE c.id = ? AND c.org_id = ?`).bind(id, orgId).first();
    if (!cur) return json({ error: 'Not found.' }, 404);
    const t = now();
    if (b.status !== undefined || b.evidenceStrength !== undefined || b.conclusionNote !== undefined) {
        const status = b.status !== undefined ? b.status : cur.status;
        const strength = b.evidenceStrength !== undefined ? b.evidenceStrength : cur.evidence_strength;
        const note = b.conclusionNote !== undefined ? clip(b.conclusionNote, 2000) : cur.conclusion_note;
        const verdict = assess({ status, strength, note, independentSources: cur.independent_sources });
        if (verdict.error) return json({ error: verdict.error, code: 'assessment_refused' }, 400);
        const decided = ['corroborated', 'disputed', 'inconclusive'].includes(status);
        await env.DB.prepare('UPDATE verification_cases SET status = ?, evidence_strength = ?, conclusion_note = ?, updated_at = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND org_id = ?')
            .bind(status, strength, note || null, t, decided ? data.auth.user.id : null, decided ? t : null, id, orgId).run();
        await auditAs(env, data, request, 'verification_case.assess', id, `${status}, evidence ${strength}`);
        return json({ ok: true });
    }
    const { v, error: bad } = fields(b, cur); if (bad) return json({ error: bad }, 400);
    await env.DB.prepare('UPDATE verification_cases SET title = ?, media_type = ?, source_name = ?, source_url = ?, captured_at = ?, claim_text = ?, excerpt = ?, language = ?, updated_at = ? WHERE id = ? AND org_id = ?')
        .bind(v.title, v.mediaType, v.sourceName, v.sourceUrl, v.capturedAt, v.claimText, v.excerpt, v.language, t, id, orgId).run();
    await auditAs(env, data, request, 'verification_case.update', id, v.title.slice(0, 120));
    return json({ ok: true });
}
