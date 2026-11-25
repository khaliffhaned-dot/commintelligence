import { json, PITCH_STATUSES, cleanUrl, parseDay } from '../_lib/outreach.js';
import { clientScope, loadClient, canAccessClientId } from '../_lib/clientaccess.js';

const MAX_PITCHES = 2000; // per organisation

/** Pitch counts and the coverage rate for one organisation. Used by this route and by /api/report. */
export async function outreachSummary(db, orgId, since = 0, clientId = null) {
    const scope = clientId ? ' AND client_id = ?' : '';
    const args = clientId ? [orgId, since, clientId] : [orgId, since];
    const { results } = await db.prepare(`SELECT status, COUNT(*) AS n FROM pitches WHERE org_id = ? AND created_at >= ?${scope} GROUP BY status`).bind(...args).all();
    const byStatus = Object.fromEntries(PITCH_STATUSES.map((s) => [s, (results.find((r) => r.status === s) || {}).n || 0]));
    const sent = byStatus.Sent + byStatus.Replied + byStatus.Covered + byStatus.Declined; // pitches that actually went out
    const now = Math.floor(Date.now() / 1000);
    const due = await db.prepare(`SELECT COUNT(*) AS n FROM pitches WHERE org_id = ? AND status IN ('Sent') AND followup_at IS NOT NULL AND followup_at <= ?${scope}`).bind(...(clientId ? [orgId, now, clientId] : [orgId, now])).first();
    return {
        byStatus, sent,
        coverageRate: sent ? Math.round((byStatus.Covered / sent) * 1000) / 10 : null,
        replyRate: sent ? Math.round(((byStatus.Replied + byStatus.Covered) / sent) * 1000) / 10 : null,
        followupsDue: due.n,
    };
}

// GET    /api/pitches                  -> pitches (with contact and linked coverage) plus summary
// POST   /api/pitches                  { subject, contactId?, clientId?, campaign?, status?, followupDate?, notes? }
// PATCH  /api/pitches?id=...           { subject?, campaign?, contactId?, clientId?, status?, followupDate?, coverageUrl?, notes? }
//                                      (contactId / clientId: null removes the link)
// DELETE /api/pitches?id=...
export async function onRequestGet({ env, data }) {
    const orgId = data.auth.org.id;
    const sc = clientScope(data.auth, 'p.client_id');
    const { results } = await env.DB.prepare(
        `SELECT p.id, p.subject, p.campaign, p.status, p.sent_at AS sentAt, p.followup_at AS followupAt, p.coverage_url AS coverageUrl,
                p.notes, p.created_at AS createdAt, p.contact_id AS contactId, c.name AS contactName, c.outlet AS contactOutlet,
                p.client_id AS clientId, cl.name AS clientName, p.campaign AS campaignName,
                i.title AS coverageTitle, i.source AS coverageSource, i.sentiment AS coverageSentiment
         FROM pitches p
         LEFT JOIN contacts c ON c.id = p.contact_id AND c.org_id = p.org_id
         LEFT JOIN clients cl ON cl.id = p.client_id AND cl.org_id = p.org_id
         LEFT JOIN items i ON i.id = p.coverage_item_id
         WHERE p.org_id = ? AND ${sc.clause} ORDER BY p.created_at DESC LIMIT 500`,
    ).bind(orgId, ...sc.args).all();
    return json({ pitches: results, summary: await outreachSummary(env.DB, orgId), statuses: PITCH_STATUSES }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const subject = String(b.subject || '').trim().slice(0, 200);
    const campaign = String(b.campaign || '').trim().slice(0, 120);
    const notes = String(b.notes || '').trim().slice(0, 1000);
    const status = b.status || 'Drafted';
    const followup = parseDay(b.followupDate);
    if (!subject) return json({ error: 'Give the pitch a subject.' }, 400);
    if (!PITCH_STATUSES.includes(status) || status === 'Covered') return json({ error: 'Choose Drafted, Sent, Replied or Declined. A pitch becomes Covered when you link the article.' }, 400);
    if (followup === undefined) return json({ error: 'Follow-up date is not valid.' }, 400);

    let clientId = null;
    if (b.clientId) {
        // The client must belong to this organisation.
        const cl = await loadClient(env, data.auth, b.clientId, { columns: 'id' });
        if (!cl) return json({ error: 'Unknown client.' }, 400);
        clientId = cl.id;
    }
    let contactId = null;
    if (b.contactId) {
        // The contact must belong to this organisation.
        const c = await env.DB.prepare('SELECT id, do_not_contact FROM contacts WHERE id = ? AND org_id = ?').bind(String(b.contactId), orgId).first();
        if (!c) return json({ error: 'Unknown contact.' }, 400);
        if (c.do_not_contact) return json({ error: 'This contact asked not to be contacted. Clear "Do not contact" on the media list first.' }, 409);
        contactId = c.id;
    }
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM pitches WHERE org_id = ?').bind(orgId).first();
    if (count.n >= MAX_PITCHES) return json({ error: `Limit of ${MAX_PITCHES} pitches reached.` }, 400);

    const now = Math.floor(Date.now() / 1000);
    const id = crypto.randomUUID();
    await env.DB.prepare(
        'INSERT INTO pitches (id, org_id, contact_id, client_id, subject, campaign, status, sent_at, followup_at, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    ).bind(id, orgId, contactId, clientId, subject, campaign || null, status, status === 'Drafted' ? null : now, followup, notes || null, now, now).run();
    return json({ ok: true, id });
}

export async function onRequestPatch({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const orgId = data.auth.org.id;
    const pitch = await env.DB.prepare('SELECT * FROM pitches WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!pitch || !(await canAccessClientId(env, data.auth, pitch.client_id))) return json({ error: 'Not found.' }, 404);

    const now = Math.floor(Date.now() / 1000);
    let { status, sent_at, followup_at, coverage_url, coverage_item_id, notes, subject, campaign, contact_id, client_id } = pitch;

    if (b.subject !== undefined) {
        subject = String(b.subject || '').trim().slice(0, 200);
        if (!subject) return json({ error: 'Give the pitch a subject.' }, 400);
    }
    if (b.campaign !== undefined) campaign = String(b.campaign || '').trim().slice(0, 120) || null;
    // A pitch can only point at this organisation's own contacts and clients.
    if (b.contactId !== undefined) {
        if (b.contactId === null || b.contactId === '') contact_id = null;
        else {
            const c = await env.DB.prepare('SELECT id, do_not_contact FROM contacts WHERE id = ? AND org_id = ?').bind(String(b.contactId), orgId).first();
            if (!c) return json({ error: 'Unknown contact.' }, 400);
            if (c.do_not_contact && c.id !== pitch.contact_id) return json({ error: 'This contact asked not to be contacted. Clear "Do not contact" on the media list first.' }, 409);
            contact_id = c.id;
        }
    }
    if (b.clientId !== undefined) {
        if (b.clientId === null || b.clientId === '') client_id = null;
        else {
            const cl = await loadClient(env, data.auth, b.clientId, { columns: 'id' });
            if (!cl) return json({ error: 'Unknown client.' }, 400);
            client_id = cl.id;
        }
    }

    if (b.status !== undefined) {
        if (!PITCH_STATUSES.includes(b.status)) return json({ error: 'Unknown status.' }, 400);
        status = b.status;
        if (status !== 'Drafted' && !sent_at) sent_at = now;
    }
    if (b.followupDate !== undefined) {
        const f = parseDay(b.followupDate);
        if (f === undefined) return json({ error: 'Follow-up date is not valid.' }, 400);
        followup_at = f;
    }
    if (b.notes !== undefined) notes = String(b.notes || '').trim().slice(0, 1000) || null;
    if (b.coverageUrl !== undefined) {
        if (b.coverageUrl === '' || b.coverageUrl === null) {
            coverage_url = null; coverage_item_id = null;
            if (status === 'Covered') status = 'Replied';
        } else {
            const url = cleanUrl(b.coverageUrl);
            if (!url) return json({ error: 'Enter a full article link starting with http:// or https://.' }, 400);
            coverage_url = url;
            // Link to the stored article when we have collected it, so sentiment and source show up in the tracker.
            const item = await env.DB.prepare('SELECT id FROM items WHERE url = ?').bind(url).first();
            coverage_item_id = item ? item.id : null;
            status = 'Covered';
            if (!sent_at) sent_at = now;
        }
    }
    if (status === 'Covered' && !coverage_url) return json({ error: 'Link the published article to mark a pitch as Covered.' }, 400);

    await env.DB.prepare('UPDATE pitches SET subject = ?, campaign = ?, contact_id = ?, client_id = ?, status = ?, sent_at = ?, followup_at = ?, coverage_url = ?, coverage_item_id = ?, notes = ?, updated_at = ? WHERE id = ? AND org_id = ?')
        .bind(subject, campaign, contact_id, client_id, status, sent_at, followup_at, coverage_url, coverage_item_id, notes, now, id, orgId).run();
    return json({ ok: true, linkedToStoredArticle: !!coverage_item_id });
}

export async function onRequestDelete({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const own = await env.DB.prepare('SELECT client_id FROM pitches WHERE id = ? AND org_id = ?').bind(id, data.auth.org.id).first();
    if (own && !(await canAccessClientId(env, data.auth, own.client_id))) return json({ error: 'Not found.' }, 404);
    const res = await env.DB.prepare('DELETE FROM pitches WHERE id = ? AND org_id = ?').bind(id, data.auth.org.id).run();
    if (!res.meta || !res.meta.changes) return json({ error: 'Not found.' }, 404);
    return json({ ok: true });
}
