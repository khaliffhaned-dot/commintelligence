// What a person agrees to when they create an account. The version names the wording they saw; change it whenever the consent text or the policies change materially.
export const CONSENT_VERSION = '2026-11-25';

/** The rows that record a sign-up: the required terms and privacy agreement, and the optional marketing choice (granted only when ticked). */
export function consentStatements(userId, orgId, { marketing }, now) {
    const row = (kind, granted) => ({ id: crypto.randomUUID(), userId, orgId, kind, granted: granted ? 1 : 0, version: CONSENT_VERSION, createdAt: now });
    return [row('terms_privacy', true), row('marketing', marketing === true)];
}

export const consentInserts = (env, rows) => rows.map((r) => env.DB.prepare('INSERT INTO consents (id, user_id, org_id, kind, granted, version, created_at) VALUES (?,?,?,?,?,?,?)').bind(r.id, r.userId, r.orgId, r.kind, r.granted, r.version, r.createdAt));
