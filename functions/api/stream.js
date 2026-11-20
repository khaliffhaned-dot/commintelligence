import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';

// Large video uploads through Cloudflare Stream. Needs two secrets: STREAM_ACCOUNT_ID and STREAM_API_TOKEN (a token with Stream edit access).
// Without them everything here reports "not set up" and the app keeps using the existing 50 MB upload, so nothing breaks.
export const streamConfigured = (env) => !!(env.STREAM_ACCOUNT_ID && env.STREAM_API_TOKEN);
export const MAX_STREAM_SECONDS = 1800; // 30 minutes

// GET  /api/stream -> { enabled }                    whether large uploads are available
// POST /api/stream -> { uploadURL, uid }             a one-time address the browser sends the video to directly, so it never passes through this server.
//                                                    The video is private (signed playback only) and limited to 30 minutes.
export async function onRequestGet({ env }) {
    return json({ enabled: streamConfigured(env), maxSeconds: MAX_STREAM_SECONDS }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ env, data }) {
    try {
        if (!streamConfigured(env)) return json({ error: 'Large video upload is not set up yet. Videos up to 50 MB still work.' }, 503);
        const auth = data.auth, orgId = auth.org.id;
        if (!(await allowAttempt(env, `stream:${orgId}`, 10, 3600))) return json({ error: 'Video upload limit reached (10 an hour). Try again later.' }, 429);
        const quota = await consume(env, auth, 'audio_clip');
        if (!quota.ok) return limitResponse(quota, 'audio_clip');
        const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.STREAM_ACCOUNT_ID)}/stream/direct_upload`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${env.STREAM_API_TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ maxDurationSeconds: MAX_STREAM_SECONDS, requireSignedURLs: true, meta: { org: orgId }, expiry: new Date(Date.now() + 3600 * 1000).toISOString() }),
        });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out || !out.success || !out.result || !out.result.uploadURL) {
            console.error('stream direct upload failed', res.status);
            return json({ error: 'The video upload could not be started. Please try again.' }, 502);
        }
        return json({ uploadURL: out.result.uploadURL, uid: out.result.uid }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('stream crashed', (e && e.stack) || e);
        return json({ error: 'Video upload is unavailable right now.' }, 500);
    }
}
