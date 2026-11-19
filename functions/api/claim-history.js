import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { shapeCheck, VERDICTS } from '../_lib/claims.js';

// GET   /api/claim-history              -> this organisation's recent checks (newest first)
// GET   /api/claim-history?id=...       -> one stored check, in full
// PATCH /api/claim-history?id=...       -> a person's review: { status: 'confirmed' | 'overridden', finalVerdict?, note? }
// The system's own verdict is never edited. A review is recorded beside it, with who and when, and written to the audit log.
// Every query is scoped to the signed-in organisation.

export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const id = new URL(request.url).searchParams.get('id');
    if (id) {
        const row = await env.DB.prepare('SELECT * FROM claim_checks WHERE id = ? AND org_id = ?').bind(id, orgId).first();
        if (!row) return json({ error: 'Not found.' }, 404);
        return json(shapeCheck(row), 200, { 'Cache-Control': 'no-store' });
    }
    const { results } = await env.DB.prepare(
        `SELECT id, claim, verdict, risk, created_at AS createdAt, created_by AS createdBy, review_status AS reviewStatus, final_verdict AS finalVerdict
         FROM claim_checks WHERE org_id = ? ORDER BY created_at DESC LIMIT 30`).bind(orgId).all();
    return json({ items: results }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPatch({ request, env, data }) {
    const orgId = data.auth.org.id;
    const id = new URL(request.url).searchParams.get('id');
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    if (!id) return json({ error: 'Missing id.' }, 400);
    const status = b.status;
    if (!['confirmed', 'overridden'].includes(status)) return json({ error: 'Status must be "confirmed" or "overridden".' }, 400);
    const row = await env.DB.prepare('SELECT verdict FROM claim_checks WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!row) return json({ error: 'Not found.' }, 404);

    let finalVerdict = row.verdict;
    if (status === 'overridden') {
        if (!VERDICTS.includes(b.finalVerdict) || b.finalVerdict === row.verdict) return json({ error: 'Choose a different verdict to override with.' }, 400);
        finalVerdict = b.finalVerdict;
    }
    const note = b.note ? String(b.note).replace(/\s+/g, ' ').trim().slice(0, 500) : null;
    if (status === 'overridden' && !note) return json({ error: 'Add a short reason for overriding the verdict.' }, 400);

    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare('UPDATE claim_checks SET review_status = ?, final_verdict = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND org_id = ?')
        .bind(status, finalVerdict, note, data.auth.user.email, now, id, orgId).run();
    await auditAs(env, data, request, 'claim.review', id, `${status}: ${row.verdict} -> ${finalVerdict}`);
    return json({ ok: true, review: { status, finalVerdict, note, reviewedBy: data.auth.user.email, reviewedAt: now } });
}
