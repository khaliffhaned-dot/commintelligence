// Everything an organisation owns, in one place, so export and deletion cannot drift apart.
// When you add a table that holds an organisation's data, add it here. tests/orgdata.test.js fails if a table with an org_id column is missing.

/** Tables keyed directly by org_id. `redact` columns are never exported (secrets or one-time tokens). */
export const ORG_TABLES = [
    { table: 'clients' },
    { table: 'client_access' },
    { table: 'contacts' },
    { table: 'pitches' },
    { table: 'newsrooms' },
    { table: 'newsroom_posts' },
    { table: 'media_files' }, // the bytes are under "<orgId>/media/" in R2 and go with deleteOrgFiles
    { table: 'campaigns' },
    { table: 'content_plan' },
    { table: 'tasks' },
    { table: 'notes' },
    { table: 'approvals' },
    { table: 'approval_steps' },
    { table: 'report_shares', redact: ['token_hash', 'url_enc'] },
    { table: 'objectives' },
    { table: 'indicators' },
    { table: 'indicator_values' },
    { table: 'tag_reviews' },
    { table: 'claim_checks' },
    { table: 'wa_connections', redact: ['pairing_code'] },
    { table: 'wa_messages' },
    { table: 'wa_alert_recipients', redact: ['phone_enc', 'phone_hash'] },
    { table: 'fb_pages', redact: ['token_enc'] },
    { table: 'fb_mentions' },
    { table: 'invites', redact: ['token_hash'] },
    { table: 'consents' },
    { table: 'audit_log' },
    { table: 'usage' },
    { table: 'webhooks', redact: ['secret_enc'] },
    { table: 'webhook_deliveries' },
    { table: 'brand_voice' },
    { table: 'draft_history', redact: ['model'] }, // which model wrote a draft stays in the audit trail, not in the customer's download
    { table: 'snapshot_approvals' },
    { table: 'audio_transcripts' },
    { table: 'audio_mentions' },
    { table: 'alerts' }, // live crisis alerts (migration 0043)
    { table: 'api_keys', redact: ['key_hash'] }, // migration 0046
    { table: 'spike_rules' },
    { table: 'spike_events' },
    { table: 'evidence_entries' },
    { table: 'verification_cases' }, // migration 0047
    { table: 'clippings' }, // migration 0048
    { table: 'feedback' }, // migration 0050
    { table: 'client_research' }, // migration 0051
    { table: 'vision_analyses' }, // org_id is NULL for the platform's own machine analyses, so those are never matched here
    { table: 'sessions', redact: ['token_hash'], exportAs: null }, // deleted with the organisation, not exported
    { table: 'trial_invites', redact: ['token_hash'], exportAs: null },
];

const MAX_ROWS = 50000;

/** Reads the organisation's data for export. Returns plain objects; secrets are removed. */
export async function collectOrgData(env, orgId) {
    const out = {};
    const org = await env.DB.prepare('SELECT id, name, created_at AS createdAt, plan, trial_ends_at AS trialEndsAt FROM orgs WHERE id = ?').bind(orgId).first();
    out.organisation = org;
    out.members = (await env.DB.prepare(
        'SELECT u.email, u.name, m.role, u.created_at AS createdAt FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY u.created_at').bind(orgId).all()).results;
    for (const t of ORG_TABLES) {
        if (t.exportAs === null) continue;
        const { results } = await env.DB.prepare(`SELECT * FROM ${t.table} WHERE org_id = ? LIMIT ${MAX_ROWS}`).bind(orgId).all();
        out[t.table] = results.map((r) => {
            const copy = { ...r };
            for (const c of t.redact || []) delete copy[c];
            return copy;
        });
    }
    return out;
}

/**
 * Deletes everything the organisation owns. D1 batches are atomic, so it is all or nothing. People who belong to no other organisation
 * are deleted too. Returns the R2 prefix to clear afterwards.
 */
export async function deleteOrg(env, orgId) {
    const members = (await env.DB.prepare('SELECT user_id FROM memberships WHERE org_id = ?').bind(orgId).all()).results.map((r) => r.user_id);
    // Users who are members of other organisations must survive.
    const orphans = [];
    for (const uid of members) {
        const other = await env.DB.prepare('SELECT 1 AS x FROM memberships WHERE user_id = ? AND org_id <> ? LIMIT 1').bind(uid, orgId).first();
        if (!other) orphans.push(uid);
    }
    const stmts = [];
    for (const t of ORG_TABLES) stmts.push(env.DB.prepare(`DELETE FROM ${t.table} WHERE org_id = ?`).bind(orgId));
    for (const uid of orphans) {
        stmts.push(env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid));
        stmts.push(env.DB.prepare('DELETE FROM auth_tokens WHERE user_id = ?').bind(uid));
        stmts.push(env.DB.prepare('DELETE FROM mfa_recovery WHERE user_id = ?').bind(uid));
        stmts.push(env.DB.prepare('DELETE FROM users WHERE id = ?').bind(uid));
    }
    stmts.push(env.DB.prepare('DELETE FROM memberships WHERE org_id = ?').bind(orgId));
    stmts.push(env.DB.prepare('DELETE FROM orgs WHERE id = ?').bind(orgId));
    await env.DB.batch(stmts);
    return { users: orphans.length, prefix: `${orgId}/` };
}

/** Removes the organisation's stored report and claim snapshots from R2. Returns how many objects were deleted. */
export async function deleteOrgFiles(env, orgId) {
    if (!env.REPORTS) return 0;
    let deleted = 0;
    for (let i = 0; i < 50; i++) {
        const listed = await env.REPORTS.list({ prefix: `${orgId}/`, limit: 500 });
        if (!listed.objects.length) break;
        await env.REPORTS.delete(listed.objects.map((o) => o.key));
        deleted += listed.objects.length;
        if (!listed.truncated) break;
    }
    return deleted;
}
