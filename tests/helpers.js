// Test helpers: an in-memory D1 stand-in (node:sqlite) loaded with every migration, and a small runner that sends a request
// through the real /api middleware and then the route handler, the same order Cloudflare Pages uses.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);

export function makeDb() {
    const sql = new DatabaseSync(':memory:');
    const dir = path.join(root, 'migrations');
    for (const f of fs.readdirSync(dir).sort()) sql.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
    // Limits that Cloudflare D1 enforces and plain SQLite does not. Without them tests pass on queries that fail in production
    // (a client with a 50-character name broke Client Coverage that way).
    const limits = (q, args) => {
        if (args.length > 100) throw new Error(`D1_ERROR: too many SQL variables (${args.length}, the limit is 100)`);
        if (/\b(LIKE|GLOB)\b/i.test(q) && args.some((a) => typeof a === 'string' && Buffer.byteLength(a) > 50)) throw new Error('D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR');
    };
    const stmt = (q, args = []) => ({
        q,
        bind: (...a) => stmt(q, a),
        first: async () => { limits(q, args); return sql.prepare(q).get(...args) ?? null; },
        all: async () => { limits(q, args); return { results: sql.prepare(q).all(...args) }; },
        run: async () => { limits(q, args); const r = sql.prepare(q).run(...args); return { meta: { changes: Number(r.changes) } }; },
    });
    return { sql, DB: { prepare: (q) => stmt(q), batch: async (list) => { const out = []; for (const s of list) out.push(/^\s*(select|with)\b/i.test(s.q) ? await s.all() : await s.run()); return out; } } };
}

/** An environment with a fresh database. `email: true` adds a fake send binding that records messages in env.outbox. */
export function makeEnv({ email = false, ai = null, extra = {} } = {}) {
    const { sql, DB } = makeDb();
    // IMAGE_CHECK: the image check is switched off in production; tests keep it on so its code stays tested (detect-off.test.js covers "off").
    const env = { DB, sql, outbox: [], IMAGE_CHECK: 'on', ...extra };
    if (email) { env.EMAIL = { send: async (m) => { env.outbox.push(m); return { messageId: 'm' + env.outbox.length }; } }; env.EMAIL_FROM = 'noreply@example.com'; }
    if (ai) env.AI = ai;
    return env;
}

let ipCounter = 0;
const handlers = {};

/** Sends a request through middleware then the route. Returns { status, body, cookie }. */
export async function api(env, route, method, { body, qs = '', cookie, headers = {}, formData } = {}) {
    const mw = await load('functions/api/_middleware.js');
    handlers[route] ??= await load(`functions/api/${route}.js`);
    const h = handlers[route]['onRequest' + method[0] + method.slice(1).toLowerCase()];
    if (!h) throw new Error(`no ${method} handler in ${route}`);
    const init = { method, headers: { 'CF-Connecting-IP': `10.0.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}`, 'X-Requested-With': 'fetch', ...headers } };
    if (cookie) init.headers.Cookie = cookie;
    if (formData) init.body = formData;
    else if (body !== undefined) { init.body = JSON.stringify(body); init.headers['Content-Type'] = 'application/json'; }
    const request = new Request(`https://app.example.com/api/${route}${qs}`, init);
    const data = {};
    const res = await mw.onRequest({ request, env, data, next: () => h({ request, env, data }) });
    const set = res.headers.get('Set-Cookie');
    let parsed = null;
    try { parsed = await res.json(); } catch { /* empty */ }
    return { status: res.status, body: parsed, cookie: set ? set.split(';')[0] : null };
}

let userCounter = 0;
/** Signs up a new organisation owner and returns their session cookie. */
export async function signUp(env, { email, orgName = 'Org', password = 'a-long-password-1' } = {}) {
    email ??= `user${++userCounter}@example.com`;
    const r = await api(env, 'auth/signup', 'POST', { body: { email, password, name: 'Test User', orgName, acceptTerms: true } });
    if (r.status !== 200) throw new Error('signup failed: ' + JSON.stringify(r.body));
    return { email, password, cookie: r.cookie, org: r.body.org, res: r };
}

export const tokenFromLink = (text, param) => decodeURIComponent((text.match(new RegExp(`[?&]${param}=([^\\s"&<]+)`)) || [])[1] || '');

/** A valid body for creating a client: the website and industry are required. The website is derived from the name. */
export const site = (name, extra = {}) => ({
    name,
    industry: 'Banking & Finance',
    website: 'https://' + String(name).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') + '.example.com',
    ...extra,
});

/** signUp, then put the organisation on the Business plan. For tests about features other than plan limits. */
export async function bizSignUp(env, opts) {
    const u = await signUp(env, opts);
    env.sql.prepare("UPDATE orgs SET plan = 'business' WHERE id = ?").run(u.org.id);
    return u;
}
