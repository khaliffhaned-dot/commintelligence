import { getAuth, json, sessionCookie, allowAttempt } from '../_lib/auth.js';
import { audit } from '../_lib/audit.js';
import { cronAuthorized, bearerAuthorized } from '../_lib/cron.js';
import { emailConfigured } from '../_lib/email.js';
import { KEY_READABLE, apiKeyAuth, bearerKey } from '../_lib/apikeys.js';

// Features that cost money (AI, detection, embeddings, news collection) need a confirmed email address once email is set up.
const VERIFIED_ONLY = ['/api/ai', '/api/detect', '/api/client-detect', '/api/semantic', '/api/claim', '/api/pull', '/api/pull-social', '/api/backfill'];

// A viewer can read everything they are allowed to see but change nothing, except their own sign-in security.
// /api/assistant is a POST only because a question is too long for an address; it reads and changes nothing.
const VIEWER_WRITES = ['/api/mfa', '/api/sessions', '/api/assistant'];

// During a trial these spend the shared news, AI-tagging and archive quotas (the news is refreshed automatically anyway).
const TRIAL_BLOCKED = ['/api/pull', '/api/pull-social', '/api/backfill'];

// Every state-changing request that succeeds is written to the audit log automatically, unless the route already wrote a more specific
// entry itself. These routes are exempt because they change nothing worth auditing or already keep their own record:
//   /api/ai, /api/detect, /api/client-detect, /api/client-coverage  compute a result and store nothing of the customer's (usage is metered)
//   /api/claim                                                       every check is stored as a claim_checks record
//   /api/org-data                                                    deleting an organisation must leave NO audit rows behind for it; it writes a system record itself
//   /api/contact-finder                                              a search: it reads public article pages and changes nothing
//   /api/assistant                                                   answers a question from the organisation's own data; changes nothing (usage is metered)
const AUDIT_EXEMPT = ['/api/ai', '/api/detect', '/api/client-detect', '/api/client-coverage', '/api/claim', '/api/org-data', '/api/contact-finder', '/api/assistant'];
const VERB = { POST: 'create', PUT: 'update', PATCH: 'update', DELETE: 'delete' };
const ACTION_OVERRIDES = { 'pull-social': 'collect', pull: 'collect', backfill: 'collect', 'tag-reviews': 'review', 'indicator-values': 'record' };

const WRITES_PER_ORG = 600;       // state-changing requests per organisation ...
const WRITE_WINDOW_SECONDS = 600; // ... per ten minutes. A script gone wrong cannot hammer the database.
const MAX_BODY_BYTES = 8 * 1024 * 1024; // the largest accepted request (an image review copy); anything bigger is refused before it is read

const isRead = (m) => ['GET', 'HEAD', 'OPTIONS'].includes(m);
const under = (path, list) => list.some((p) => path === p || path.startsWith(p + '/'));

// The API's version. Every response says so (X-API-Version), so a client can log it and know which contract it was talking to. The URL
// /api/<route> IS v1, and /api/v1/<route> is the same thing under its versioned name (functions/api/v1/). A breaking change will be
// a /api/v2/ route, with v1 kept working; see CHANGELOG.md.
const API_VERSION = '1';

/** "/api/v1/clients" is "/api/clients": every rule below is written against the unversioned path, so both names are treated identically. */
const unversioned = (pathname) => pathname.replace(/^\/api\/v1(?=\/|$)/, '/api');

/** The headers every API answer carries. One place sets them, so no route can forget them: the request id for support, the API version
 *  for clients, no-store so a private answer is never kept in a shared cache, and nosniff so a browser cannot guess a different type. */
const API_HEADERS = (requestId) => ({
    'X-Request-Id': requestId,
    'X-API-Version': API_VERSION,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
});

/** Adds the request id, the API version and the shared headers to a response (cloning it if its headers are locked). */
function withRequestId(res, requestId) {
    if (res.status === 101) return res; // a WebSocket upgrade: rebuilding the response would drop the socket
    const headers = API_HEADERS(requestId);
    // A route may set its own stricter Cache-Control (for example "private, no-store" on a media file). The shared value is a floor,
    // not a replacement: it is set only where the route set none, so no answer becomes more cacheable than its route intended.
    if (!res.headers.has('Cache-Control')) headers['Cache-Control'] = 'no-store';
    else delete headers['Cache-Control'];
    try { for (const [k, v] of Object.entries(headers)) res.headers.set(k, v); return res; } catch { /* locked headers */ }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
    return out;
}

// Runs before every /api/* route.
//  0. Every request gets an id (returned as X-Request-Id and written to logs). Any unexpected error becomes a JSON 500 that quotes that id,
//     never a bare error page, so a customer can give support one reference and we can find the exact failure.
//  1. CSRF: state-changing requests must carry a custom header, which a cross-site form or image cannot send.
//  2. /api/auth/* is open (sign-in, sign-up, reset); /api/public/* is open for plain reads (the landing page's news strip). /api/cron/* needs the cron secret; /api/vision/* needs it as a Bearer token.
//     Everything else needs a session.
//  3. Viewers are read-only; with email configured, unverified accounts cannot use cost-bearing features; trials are limited.
//  4. State-changing requests are rate-limited per organisation and, when they succeed, audited.
export async function onRequest(context) {
    const requestId = crypto.randomUUID();
    const { request } = context;
    try {
        return withRequestId(await handle(context, requestId), requestId);
    } catch (e) {
        console.error(JSON.stringify({ level: 'error', requestId, method: request.method, path: new URL(request.url).pathname, message: String((e && e.message) || e).slice(0, 300), stack: String((e && e.stack) || '').split('\n').slice(0, 4).join(' | ').slice(0, 500) }));
        return withRequestId(json({ error: 'Something went wrong on our side. Please try again, and quote this reference if it keeps happening.', requestId, code: 'server_error' }, 500), requestId);
    }
}

/** A call to /api/vision/* with a valid Bearer secret, or to /api/cron/* with a valid X-Cron-Secret. Authentication itself is unchanged and still happens below. */
async function isMachineCall(request, env, path) {
    if (under(path, ['/api/vision'])) return bearerAuthorized(request, env);
    if (path.startsWith('/api/cron/')) return cronAuthorized(request, env);
    return false;
}

async function handle(context, requestId) {
    const { request, env, next, data } = context;
    const path = unversioned(new URL(request.url).pathname); // /api/v1/x is judged exactly as /api/x: the gates below cannot be skipped by the other name

    // CSRF applies to requests that ride on a browser session. A machine call on the machine endpoints, carrying the shared secret (as a Bearer
    // token or in X-Cron-Secret), is not forgeable cross-site: a foreign page cannot set those headers. It is exempt only when the secret is
    // actually valid and only on those endpoints, so a made-up Authorization header on a cookie-session route does not skip the check.
    if (!isRead(request.method) && request.headers.get('X-Requested-With') !== 'fetch' && !(await isMachineCall(request, env, path))) {
        return json({ error: 'Forbidden.' }, 403);
    }
    if (Number(request.headers.get('Content-Length') || 0) > MAX_BODY_BYTES) return json({ error: 'That request is too large.' }, 413);
    if (path === '/api/health') return next(); // public on purpose: uptime monitors and the deploy smoke test call it without a session
    if (!env.DB) return json({ error: 'Missing D1 (DB) binding.' }, 500);

    if (path.startsWith('/api/auth/')) return next();

    // Public, read-only, session-less: the landing page's news strip (functions/api/public/). Reads only the shared stored news, returns only
    // what a news site publishes about itself, and is cached. Anything that is not a plain read is refused here, before any route sees it.
    if (path.startsWith('/api/public/')) return isRead(request.method) ? next() : json({ error: 'Not found.' }, 404);

    if (path.startsWith('/api/cron/')) {
        if (!(await cronAuthorized(request, env))) return json({ error: 'Not found.' }, 404);
        data.cron = true;
        return next();
    }

    // Machine endpoint (no browser session). It is authenticated here, not left to the route: a bearer token, fail closed, constant time.
    // A cookie-less bearer call cannot be forged cross-site, and the endpoint stays unreachable unless CRON_SECRET is configured.
    if (under(path, ['/api/vision'])) {
        if (!(await bearerAuthorized(request, env))) return json({ success: false, error: 'Unauthorized' }, 401);
        data.machine = true;
        data.requestId = requestId;
        return next();
    }

    // An API key (Authorization: Bearer prv_...) reads a short list of coverage routes as a viewer, and nothing else. It never changes data,
    // never reaches members, settings, exports or other keys, and is rate-limited per key. See functions/_lib/apikeys.js.
    const apiKey = bearerKey(request);
    if (apiKey) {
        if (!isRead(request.method)) return json({ error: 'An API key can only read.', code: 'key_read_only' }, 403);
        if (!under(path, KEY_READABLE)) return json({ error: 'This key cannot read that.', code: 'key_scope' }, 403);
        const ka = await apiKeyAuth(env, apiKey);
        if (!ka) return json({ error: 'That key is not valid, or has been revoked.' }, 401);
        if (ka.org.trialEndsAt && Math.floor(Date.now() / 1000) >= ka.org.trialEndsAt) return json({ error: 'Your trial has ended. Contact us to keep using PRVAIL.', code: 'trial_ended' }, 403);
        if (!(await allowAttempt(env, `k:${ka.user.id}`, 300, 60))) return json({ error: 'Too many requests. Slow down.', code: 'rate_limited' }, 429);
        data.auth = ka; data.requestId = requestId;
        return next();
    }

    const auth = await getAuth(request, env);
    if (!auth) return json({ error: 'Please sign in.' }, 401);
    data.auth = auth;
    data.requestId = requestId;

    if (auth.role === 'viewer' && !isRead(request.method) && !under(path, VIEWER_WRITES)) {
        return json({ error: 'Your role is read-only. Ask an organisation owner if you need to make changes.', code: 'read_only' }, 403);
    }

    if (emailConfigured(env) && !auth.user.emailVerified && under(path, VERIFIED_ONLY)) {
        return json({ error: 'Confirm your email address first. Check your inbox for the link.', code: 'email_unverified' }, 403);
    }
    // Trial accounts stop working when the trial ends, and cannot spend shared quotas while it lasts.
    if (auth.org.trialEndsAt) {
        if (Math.floor(Date.now() / 1000) >= auth.org.trialEndsAt) return json({ error: 'Your trial has ended. Contact us to keep using PRVAIL.', code: 'trial_ended' }, 403);
        if (!isRead(request.method) && under(path, TRIAL_BLOCKED)) {
            return json({ error: 'Not available during a trial. The news is refreshed automatically every 30 minutes.', code: 'trial_limited' }, 403);
        }
    }
    if (!isRead(request.method) && !(await allowAttempt(env, `w:${auth.org.id}`, WRITES_PER_ORG, WRITE_WINDOW_SECONDS))) {
        return json({ error: 'Too many changes in a short time. Wait a few minutes and try again.', code: 'rate_limited' }, 429);
    }

    const res = await next();

    // Audit every successful state change that did not write its own, more specific, entry.
    if (!isRead(request.method) && res.status < 400 && !data._audited && !under(path, AUDIT_EXEMPT)) {
        const resource = path.replace(/^\/api\//, '').split('/')[0];
        const id = new URL(request.url).searchParams.get('id') || new URL(request.url).searchParams.get('userId') || null;
        await audit(env, { orgId: auth.org.id, userId: auth.user.id, actor: auth.user.email, action: `${resource}.${ACTION_OVERRIDES[resource] || VERB[request.method] || request.method.toLowerCase()}`, target: id, detail: `req ${requestId}`, request });
    }

    // The session slid forward: refresh the cookie's lifetime too, so staying active keeps you signed in (up to the absolute limit).
    if (auth.session && auth.session.renewCookieSeconds) {
        const out = new Response(res.body, res);
        out.headers.append('Set-Cookie', sessionCookie(auth._token, auth.session.renewCookieSeconds));
        return out;
    }
    return res;
}
