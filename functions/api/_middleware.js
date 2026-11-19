import { getAuth, json, sessionCookie } from '../_lib/auth.js';
import { cronAuthorized } from '../_lib/cron.js';
import { emailConfigured } from '../_lib/email.js';

// Features that cost money (AI, detection, embeddings, news collection) need a confirmed email address once email is set up.
const VERIFIED_ONLY = ['/api/ai', '/api/detect', '/api/client-detect', '/api/semantic', '/api/claim', '/api/pull', '/api/pull-social', '/api/backfill'];

// A viewer can read everything they are allowed to see but change nothing, except their own sign-in security.
const VIEWER_WRITES = ['/api/mfa', '/api/sessions'];

// During a trial these spend the shared news, AI-tagging and archive quotas (the news is refreshed automatically anyway).
const TRIAL_BLOCKED = ['/api/pull', '/api/pull-social', '/api/backfill'];

// Runs before every /api/* route.
//  1. CSRF: state-changing requests must carry a custom header, which a cross-site form or image cannot send.
//  2. /api/auth/* is open (sign-in, sign-up, reset). /api/cron/* needs the cron secret. Everything else needs a session.
//  3. With email configured, unverified accounts cannot use cost-bearing features.
export async function onRequest(context) {
    const { request, env, next, data } = context;
    const path = new URL(request.url).pathname;

    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && request.headers.get('X-Requested-With') !== 'fetch') {
        return json({ error: 'Forbidden.' }, 403);
    }
    if (path === '/api/health') return next(); // public on purpose: uptime monitors and the deploy smoke test call it without a session
    if (!env.DB) return json({ error: 'Missing D1 (DB) binding.' }, 500);

    if (path.startsWith('/api/auth/')) return next();

    if (path.startsWith('/api/cron/')) {
        if (!(await cronAuthorized(request, env))) return json({ error: 'Not found.' }, 404);
        data.cron = true;
        return next();
    }

    const auth = await getAuth(request, env);
    if (!auth) return json({ error: 'Please sign in.' }, 401);
    data.auth = auth;

    if (auth.role === 'viewer' && !['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !VIEWER_WRITES.some((p) => path === p || path.startsWith(p + '/'))) {
        return json({ error: 'Your role is read-only. Ask an organisation owner if you need to make changes.', code: 'read_only' }, 403);
    }

    if (emailConfigured(env) && !auth.user.emailVerified && VERIFIED_ONLY.some((p) => path === p || path.startsWith(p + '/'))) {
        return json({ error: 'Confirm your email address first. Check your inbox for the link.', code: 'email_unverified' }, 403);
    }
    // Trial accounts stop working when the trial ends, and cannot spend shared quotas while it lasts.
    if (auth.org.trialEndsAt) {
        if (Math.floor(Date.now() / 1000) >= auth.org.trialEndsAt) return json({ error: 'Your trial has ended. Contact us to keep using PRVAIL.', code: 'trial_ended' }, 403);
        if (request.method !== 'GET' && TRIAL_BLOCKED.some((p) => path === p || path.startsWith(p + '/'))) {
            return json({ error: 'Not available during a trial. The news is refreshed automatically every 30 minutes.', code: 'trial_limited' }, 403);
        }
    }
    const res = await next();
    // The session slid forward: refresh the cookie's lifetime too, so staying active keeps you signed in (up to the absolute limit).
    if (auth.session && auth.session.renewCookieSeconds) {
        const out = new Response(res.body, res);
        out.headers.append('Set-Cookie', sessionCookie(auth._token, auth.session.renewCookieSeconds));
        return out;
    }
    return res;
}
