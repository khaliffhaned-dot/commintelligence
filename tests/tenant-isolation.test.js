import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeDb } from './helpers.js';

// Tenant isolation, enforced. In this product the tenant is the organisation and its column is org_id (see functions/_lib/tenant.js).
// Three layers: (1) every table is classified, so a new one forces a decision; (2) a static scan of every SQL statement; (3) a dynamic
// sweep with two real organisations (further down).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { sql: schema } = makeDb();
const ALL_TABLES = schema.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
const hasOrgId = (t) => schema.prepare(`PRAGMA table_info(${t})`).all().some((c) => c.name === 'org_id');
const TENANT_TABLES = ALL_TABLES.filter(hasOrgId);

/** Tables that deliberately have NO org_id, and why. A table not here and without org_id fails the first test. */
const NOT_TENANT = {
    orgs: 'the tenant itself (keyed by id)',
    users: 'a person is global; which organisation(s) they belong to is in memberships',
    auth_attempts: 'rate-limit counters keyed by address or account',
    waitlist: 'early-access requests from visitors who have no account or organisation yet; read only by the site admin',
    auth_tokens: 'one-time tokens keyed by user',
    mfa_recovery: 'recovery codes keyed by user',
    meta: 'platform key/value state',
    items: 'the SHARED public news archive: every organisation reads the same coverage',
    social_posts: 'the SHARED public social archive',
    channel_health: 'how each PUBLIC Telegram channel answered the cron worker; platform-wide, holds no customer data',
    feeds: 'platform configuration; managed by the platform operator only (see functions/api/feeds.js)',
    failed_jobs: 'platform queue failures (system level)',
};

// ---- 1. every table is classified ----

test('isolation: every table either carries org_id or is on the reviewed list of shared/platform tables, with a reason', () => {
    const unclassified = ALL_TABLES.filter((t) => !hasOrgId(t) && !(t in NOT_TENANT));
    assert.deepEqual(unclassified, [], `New table(s) without an org_id column and not on the reviewed list: ${unclassified.join(', ')}. Add org_id (tenant data) or list it in NOT_TENANT with the reason it is shared.`);
    const stale = Object.keys(NOT_TENANT).filter((t) => !ALL_TABLES.includes(t) || hasOrgId(t));
    assert.deepEqual(stale, [], 'NOT_TENANT lists a table that no longer exists or now has org_id');
    for (const [t, why] of Object.entries(NOT_TENANT)) assert.ok(why.length > 10, `${t} needs a reason`);
});

// ---- 2. every SQL statement ----

const SKIP_DIRS = new Set(['node_modules']);
const sourceFiles = [];
(function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(p); } else if (p.endsWith('.js')) sourceFiles.push(p);
    }
})(path.join(root, 'functions'));
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.js')) sourceFiles.push(p); } })(path.join(root, 'cron-worker', 'src'));

const rel = (f) => path.relative(root, f).split(path.sep).join('/');
const squash = (s) => s.replace(/\s+/g, ' ').trim();
// The statement must name org_id in a condition (WHERE / AND / ON), not merely select the column.
const ORG_PREDICATE = /\b(WHERE|AND|ON|OR)\s+\(?\s*[\w.]*org_id\s*(=|IN\b|<>)/i;
const touches = (text, table) => new RegExp(String.raw`\b(FROM|JOIN|UPDATE)\s+` + table + String.raw`\b`, 'i').test(text);

/** Every .prepare(<literal>) in the code: { file, line, text }. `dynamic` collects prepare() calls whose SQL is built elsewhere. */
function collect() {
    const found = [], dynamic = [];
    for (const f of sourceFiles) {
        const src = fs.readFileSync(f, 'utf8');
        const literal = /\.prepare\(\s*(`[^`]*`|'[^']*'|"[^"]*")/g;
        let m;
        while ((m = literal.exec(src))) found.push({ file: rel(f), line: src.slice(0, m.index).split('\n').length, text: squash(m[1].slice(1, -1)) });
        const any = /\.prepare\(\s*([A-Za-z_][\w.]*)\s*\)/g;
        while ((m = any.exec(src))) dynamic.push({ file: rel(f), line: src.slice(0, m.index).split('\n').length, expr: m[1] });
    }
    return { found, dynamic };
}
const { found: STATEMENTS, dynamic: DYNAMIC } = collect();

test('the scan itself works: it sees plenty of statements and recognises the shapes it is meant to judge', () => {
    // A scan that checks nothing reports "clean". These guard against that: the numbers are floors, and known statements must be found.
    assert.ok(STATEMENTS.length > 250, `only ${STATEMENTS.length} statements found`);
    assert.ok(TENANT_TABLES.length >= 15, 'tenant tables come from the real schema');
    assert.ok(TENANT_TABLES.includes('clients') && TENANT_TABLES.includes('audit_log') && TENANT_TABLES.includes('vision_analyses'));
    const logout = STATEMENTS.find((s) => s.file.endsWith('auth/logout.js') && /^DELETE FROM sessions/.test(s.text));
    assert.ok(logout, 'the logout statement is found');
    assert.ok(touches(logout.text, 'sessions'), 'and recognised as touching a tenant table');
    assert.ok(!ORG_PREDICATE.test(logout.text), 'and recognised as having no org_id condition');
    assert.ok(ORG_PREDICATE.test('SELECT * FROM clients WHERE id = ? AND org_id = ?'));
    assert.ok(ORG_PREDICATE.test('SELECT * FROM clients c JOIN x ON x.org_id = c.org_id'));
    assert.ok(!ORG_PREDICATE.test('SELECT s.user_id, s.org_id FROM sessions s WHERE s.token_hash = ?'), 'selecting the column is not scoping by it');
});

/**
 * Statements on a tenant table that are correct WITHOUT an org_id condition. Every one was read by a person. Adding to this list is a
 * security decision: say why another organisation still cannot reach the row. `ensures` (optional) is code elsewhere in the file that the
 * reasoning depends on; if it is edited away, the test fails and the entry must be re-reviewed.
 */
const BY_SECRET = 'the row is found by a secret only its own holder has (a token hash), before any organisation context exists';
const OWN_MEMBERSHIPS = 'the signed-in or signing-in person\'s own memberships, by user_id: this is how their organisation is determined';
const SYSTEM_JOB = 'a platform-wide maintenance job (cron or webhook), not a request on behalf of an organisation';
const PLATFORM_ADMIN = 'platform-administrator only (requireSiteAdmin); trial links exist before any organisation does';
const SCHEMA_PROBE = 'a one-row schema probe for /api/health; nothing from the row is returned';
const REVIEWED_WITHOUT_ORG = [
    { file: 'functions/n/[[path]].js', startsWith: 'SELECT org_id, slug, name, about, contact_email FROM newsrooms WHERE slug', why: 'the public newsroom is found by its public address; only published releases of that organisation are then read, by its org_id' },
    { file: 'functions/r/[token].js', startsWith: 'SELECT id, org_id, snapshot_key, title, expires_at, revoked_at FROM report_shares WHERE token_hash', why: BY_SECRET },
    { file: 'functions/api/auth/accept-invite.js', startsWith: 'SELECT i.id, i.org_id AS orgId', why: BY_SECRET },
    { file: 'functions/api/auth/accept-invite.js', startsWith: 'UPDATE invites SET accepted_at', why: 'by the invite id that was just found through its secret token' },
    { file: 'functions/api/auth/admin.js', startsWith: 'SELECT o.id, o.name FROM memberships', why: OWN_MEMBERSHIPS },
    { file: 'functions/api/auth/login.js', startsWith: 'SELECT org_id FROM memberships WHERE user_id', why: OWN_MEMBERSHIPS },
    { file: 'functions/api/auth/login.js', startsWith: 'SELECT o.id, o.name, m.role FROM memberships', why: OWN_MEMBERSHIPS },
    { file: 'functions/api/auth/mfa.js', startsWith: 'SELECT o.id, o.name, m.role FROM memberships', why: OWN_MEMBERSHIPS },
    { file: 'functions/api/auth/magic.js', startsWith: 'SELECT o.id, o.name, m.role FROM memberships', why: OWN_MEMBERSHIPS + ' (the person was identified by the one-time token in the emailed link)' },
    { file: 'functions/api/auth/google.js', startsWith: 'SELECT o.id, o.name, m.role FROM memberships', why: OWN_MEMBERSHIPS + ' (the person was identified by a Google token the server verified)' },
    { file: 'functions/api/auth/reset.js', startsWith: 'SELECT u.email, m.org_id AS orgId FROM users u JOIN memberships', why: 'the person whose one-time reset token was just verified' },
    { file: 'functions/api/auth/logout.js', startsWith: 'DELETE FROM sessions WHERE token_hash', why: BY_SECRET },
    { file: 'functions/api/auth/logout.js', startsWith: 'SELECT s.user_id, s.org_id, u.email FROM sessions s', why: BY_SECRET },
    { file: 'functions/api/auth/signup.js', startsWith: 'SELECT id, days FROM trial_invites WHERE token_hash', why: BY_SECRET },
    { file: 'functions/api/auth/signup.js', startsWith: 'UPDATE trial_invites SET used_at', why: 'by the trial link id just found through its secret token' },
    // clients: the WHERE is built in a variable that always starts with the organisation
    ...['SELECT * FROM clients WHERE ${where} ORDER BY name COLLATE NOCASE LIMIT ?', 'SELECT * FROM clients WHERE ${where} ORDER BY name COLLATE NOCASE LIMIT ? OFFSET ?', 'SELECT COUNT(*) AS n FROM clients WHERE ${where}']
        .map((startsWith) => ({ file: 'functions/api/clients.js', startsWith, why: '${where} is built as "org_id = ? AND ..." with the organisation as its first argument', ensures: /const where = `org_id = \?/ })),
    { file: 'functions/api/health.js', startsWith: 'SELECT 1 FROM claim_checks LIMIT 1', why: SCHEMA_PROBE },
    { file: 'functions/api/health.js', startsWith: 'SELECT archived_at, restricted, logo_key FROM clients LIMIT 1', why: SCHEMA_PROBE },
    { file: 'functions/api/health.js', startsWith: 'SELECT 1 FROM client_access LIMIT 1', why: SCHEMA_PROBE },
    { file: 'functions/api/health.js', startsWith: 'SELECT user_agent FROM audit_log LIMIT 1', why: SCHEMA_PROBE },
    { file: 'functions/api/health.js', startsWith: 'SELECT org_id FROM vision_analyses LIMIT 1', why: SCHEMA_PROBE },
    { file: 'functions/api/trials.js', startsWith: 'SELECT COUNT(*) AS n FROM trial_invites', why: PLATFORM_ADMIN, ensures: /requireSiteAdmin/ },
    { file: 'functions/api/trials.js', startsWith: 'UPDATE trial_invites SET revoked_at', why: PLATFORM_ADMIN, ensures: /requireSiteAdmin/ },
    { file: 'functions/_lib/auth.js', startsWith: 'UPDATE sessions SET last_used_at', why: BY_SECRET },
    { file: 'functions/_lib/auth.js', startsWith: 'DELETE FROM sessions WHERE expires_at', why: SYSTEM_JOB },
    { file: 'functions/_lib/auth.js', startsWith: 'DELETE FROM audit_log WHERE created_at', why: SYSTEM_JOB + ' (audit retention)' },
    { file: 'functions/_lib/auth.js', startsWith: 'DELETE FROM invites WHERE expires_at', why: SYSTEM_JOB },
    { file: 'functions/_lib/auth.js', startsWith: 'DELETE FROM sessions WHERE user_id', why: 'ends one person\'s own sessions (their password changed or they were removed)' },
    { file: 'functions/api/feedback.js', startsWith: 'SELECT id, email, screen, rating, message, created_at AS createdAt FROM feedback', why: 'site admin only (requireSiteAdmin): reads the testers\' feedback across organisations' },
    { file: 'functions/api/pilot-digest.js', startsWith: 'SELECT COUNT(*) AS issued,', why: PLATFORM_ADMIN + ' (the pilot digest counts trial links across organisations)', ensures: /requireSiteAdmin/ },
    { file: 'functions/api/pilot-digest.js', startsWith: 'SELECT COUNT(*) AS total, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS recent, AVG(rating)', why: PLATFORM_ADMIN + ' (the pilot digest summarises tester feedback across organisations)', ensures: /requireSiteAdmin/ },
    { file: 'functions/api/pilot-digest.js', startsWith: 'SELECT screen, COUNT(*) AS n', why: PLATFORM_ADMIN + ' (the pilot digest groups tester feedback by screen across organisations)', ensures: /requireSiteAdmin/ },
    { file: 'functions/api/pilot-digest.js', startsWith: 'SELECT COUNT(*) AS total, SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS recent FROM claim_checks', why: PLATFORM_ADMIN + ' (the pilot digest counts Claim Check runs across organisations)', ensures: /requireSiteAdmin/ },
    { file: 'functions/api/waitlist.js', startsWith: 'SELECT COUNT(*) AS n FROM trial_invites', why: PLATFORM_ADMIN + ' (the invite blast checks the unused-link cap before creating links)', ensures: /requireSiteAdmin/ },
    { file: 'functions/api/waitlist.js', startsWith: 'DELETE FROM trial_invites WHERE id = ? AND used_at IS NULL', why: 'removes the link just created when its email failed, by the id just inserted; site admin only', ensures: /requireSiteAdmin/ },
    { file: 'functions/_lib/autoclip.js', startsWith: 'SELECT id, org_id, name, watchlist FROM clients WHERE archived_at', why: SYSTEM_JOB + ' (auto-clip lists every active client; each clipping is then written under its own org_id)' },
    { file: 'functions/_lib/clientstore.js', startsWith: 'SELECT id, org_id, logo_key FROM clients WHERE archived_at', why: SYSTEM_JOB + ' (the 30-day purge of archived clients)' },
    { file: 'functions/_lib/orgdata.js', startsWith: 'DELETE FROM sessions WHERE user_id', why: 'ends the sessions of a person being erased along with their organisation (they belong to no other)' },
    { file: 'functions/_lib/webhooks.js', startsWith: 'SELECT d.id, d.org_id, d.webhook_id', why: SYSTEM_JOB + ' (retrying due deliveries; every row carries its own organisation and each later statement is scoped by it)' },
    { file: 'functions/_lib/webhooks.js', startsWith: 'SELECT org_id, events FROM webhooks WHERE active', why: SYSTEM_JOB + ' (finding which organisations want data-driven events; everything after is scoped to one organisation)' },
    { file: 'functions/_lib/livealerts.js', startsWith: 'SELECT c.id, c.org_id, c.name, c.watchlist, o.risk_min_conf', why: SYSTEM_JOB + ' (live alerts: matching one new article against every watchlist; each row carries its own org_id and the alert insert, webhook emit and owner lookup are scoped by it)' },
    { file: 'functions/_lib/livesources.js', startsWith: 'SELECT name, watchlist FROM clients', why: SYSTEM_JOB + ' (live social sources: which brand names and terms to keep from public posts; only the terms are read, and the posts go to the shared social table like YouTube and Reddit)' },
    { file: 'functions/_lib/apikeys.js', startsWith: 'SELECT k.id, k.org_id AS orgId, k.name', why: BY_SECRET + ' (an API key identifies its own organisation)' },
    { file: 'functions/_lib/retention.js', startsWith: 'DELETE FROM tag_reviews WHERE item_kind', why: SYSTEM_JOB + ' (removing reviews of articles that retention deleted)' },
    { file: 'functions/_lib/whatsapp.js', startsWith: 'SELECT id, org_id, client_id, pairing_code', why: 'the inbound webhook finds which organisation owns a phone number, by Meta\'s globally unique phone_number_id' },
    { file: 'functions/_lib/whatsapp.js', startsWith: 'DELETE FROM wa_connections WHERE id', why: 'a pending pairing, deleted by the id just looked up from its code' },
    { file: 'functions/_lib/whatsapp.js', startsWith: 'DELETE FROM wa_messages WHERE published_at', why: SYSTEM_JOB + ' (message retention)' },
    { file: 'functions/_lib/whatsapp.js', startsWith: 'DELETE FROM wa_connections WHERE pairing_code IS NOT NULL', why: SYSTEM_JOB + ' (expired pairings)' },
    { file: 'functions/_lib/whatsapp.js', startsWith: 'SELECT id, text FROM wa_messages WHERE classified = 0', why: SYSTEM_JOB + ' (tagging the backlog)' },
    { file: 'functions/_lib/whatsapp.js', startsWith: 'UPDATE wa_messages SET sector', why: SYSTEM_JOB + ' (tagging, by the message id from the backlog query)' },
    { file: 'functions/_lib/facebook.js', startsWith: 'SELECT id, org_id, client_id, page_id, platform, token_enc FROM fb_pages', why: SYSTEM_JOB + ' (reading every connected Page; each row carries its own org_id and every later statement is scoped by it)' },
    { file: 'functions/_lib/facebook.js', startsWith: 'DELETE FROM fb_mentions WHERE published_at', why: SYSTEM_JOB + ' (mention retention)' },
    { file: 'functions/_lib/facebook.js', startsWith: 'SELECT id, text FROM fb_mentions WHERE classified = 0', why: SYSTEM_JOB + ' (tagging the backlog)' },
    { file: 'functions/_lib/facebook.js', startsWith: 'UPDATE fb_mentions SET sector', why: SYSTEM_JOB + ' (tagging, by the mention id from the backlog query)' },
];
const reviewedFor = (s) => REVIEWED_WITHOUT_ORG.find((r) => r.file === s.file && s.text.startsWith(r.startsWith));

test('isolation: every SELECT, UPDATE and DELETE on a tenant table names org_id in a condition, unless reviewed and justified', () => {
    const offenders = [];
    for (const s of STATEMENTS) {
        if (!/^(SELECT|UPDATE|DELETE)/i.test(s.text)) continue;
        const tables = TENANT_TABLES.filter((t) => touches(s.text, t));
        if (!tables.length || ORG_PREDICATE.test(s.text)) continue;
        if (reviewedFor(s)) continue;
        offenders.push(`${s.file}:${s.line} [${tables.join(',')}] ${s.text.slice(0, 110)}`);
    }
    assert.deepEqual(offenders, [], 'A statement on a tenant table has no org_id condition. Add one, or (if another organisation really cannot reach the row) add it to REVIEWED_WITHOUT_ORG with the reason:\n' + offenders.join('\n'));
});

test('isolation: the review list stays honest: no entry is stale, every entry has a reason, and the code an entry relies on is still there', () => {
    for (const r of REVIEWED_WITHOUT_ORG) {
        assert.ok(r.why && r.why.length > 15, `${r.file} / ${r.startsWith}: needs a reason`);
        const used = STATEMENTS.some((s) => s.file === r.file && s.text.startsWith(r.startsWith) && !ORG_PREDICATE.test(s.text));
        assert.ok(used, `stale entry (the statement is gone or now has org_id; remove it): ${r.file} / ${r.startsWith}`);
        if (r.ensures) assert.match(fs.readFileSync(path.join(root, r.file), 'utf8'), r.ensures, `${r.file}: the code that makes "${r.startsWith.slice(0, 40)}..." safe was changed; re-review it`);
    }
});

test('isolation: every INSERT into a tenant table sets org_id, unless reviewed', () => {
    const REVIEWED_INSERTS = { trial_invites: 'created by the platform admin before any organisation exists; the organisation is attached when the link is claimed' };
    const offenders = [];
    for (const s of STATEMENTS) {
        const m = /^INSERT(?: OR \w+)? INTO (\w+)\s*\(([^)]*)\)/i.exec(s.text);
        if (!m || !TENANT_TABLES.includes(m[1])) continue;
        if (/\borg_id\b/.test(m[2]) || m[1] in REVIEWED_INSERTS) continue;
        offenders.push(`${s.file}:${s.line} INSERT INTO ${m[1]}`);
    }
    assert.deepEqual(offenders, [], 'A row is created in a tenant table with no org_id:\n' + offenders.join('\n'));
});

test('isolation: SQL built from a variable cannot be scanned, so each such file is reviewed by name', () => {
    const REVIEWED_DYNAMIC = {
        'functions/api/overview.js': 'the helpers one()/all() only query the shared archive (items, social_posts); the one tenant query is a literal with org_id',
        'functions/api/stats.js': 'shared archive only (items)',
        'functions/api/report.js': 'shared archive only (items, social_posts); per-organisation figures come from org-scoped helpers',
    };
    const unreviewed = DYNAMIC.filter((d) => !(d.file in REVIEWED_DYNAMIC)).map((d) => `${d.file}:${d.line} prepare(${d.expr})`);
    assert.deepEqual(unreviewed, [], 'prepare() with SQL built elsewhere in a file nobody has reviewed:\n' + unreviewed.join('\n'));
    for (const f of Object.keys(REVIEWED_DYNAMIC)) assert.ok(DYNAMIC.some((d) => d.file === f), `${f} no longer builds dynamic SQL: remove it from the reviewed list`);
});

test('isolation: the dynamically built statements in the reviewed files really do touch only shared tables', () => {
    for (const file of ['functions/api/overview.js', 'functions/api/stats.js', 'functions/api/report.js']) {
        const src = fs.readFileSync(path.join(root, file), 'utf8');
        // every helper call of the form one('SELECT ...') / all("SELECT ...") / q('SELECT ...') that names a table
        for (const m of src.matchAll(/\b(?:one|all|q)\(\s*(["'`])((?:SELECT|UPDATE|DELETE)[\s\S]*?)\1/g)) {
            const text = squash(m[2]);
            for (const t of TENANT_TABLES) assert.ok(!touches(text, t) || ORG_PREDICATE.test(text), `${file}: a helper query touches tenant table ${t} without org_id: ${text.slice(0, 100)}`);
        }
    }
});
