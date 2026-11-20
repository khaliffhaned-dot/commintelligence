import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';

// Large video uploads through Cloudflare Stream. Needs two secrets: STREAM_ACCOUNT_ID and STREAM_API_TOKEN (a token with Stream edit access).
// Without them everything here reports "not set up" and the app keeps using the existing 50 MB upload, so nothing breaks.
export const streamConfigured = (env) => !!(env.STREAM_ACCOUNT_ID && env.STREAM_API_TOKEN);
export const MAX_STREAM_SECONDS = 1800; // 30 minutes
const base = (env) => `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(env.STREAM_ACCOUNT_ID)}/stream`;
const headers = (env) => ({ Authorization: `Bearer ${env.STREAM_API_TOKEN}`, 'Content-Type': 'application/json' });

/** Removes a video from Stream. Used when a clip is deleted. Never throws. */
export async function deleteStreamVideo(env, uid) {
    if (!streamConfigured(env) || !uid) return;
    try { await fetch(`${base(env)}/${encodeURIComponent(uid)}`, { method: 'DELETE', headers: headers(env) }); } catch (e) { console.error('stream delete failed', e && e.message); }
}

// GET  /api/stream -> { enabled }                    whether large uploads are available
// POST /api/stream -> { uploadURL, uid }             a one-time address the browser sends the video to directly, so it never passes through this server.
//                                                    The video is private (signed playback only) and limited to 30 minutes.
// PATCH /api/stream { clipId, uid } -> links an uploaded video to one of this organisation's clips (only if Stream says the video was made for this organisation)
// GET  /api/stream?clip=ID           -> { url } a short-lived signed player address for that clip's video
export async function onRequestGet({ request, env, data }) {
    const clip = new URL(request.url).searchParams.get('clip');
    if (!clip) return json({ enabled: streamConfigured(env), maxSeconds: MAX_STREAM_SECONDS }, 200, { 'Cache-Control': 'no-store' });
    if (!streamConfigured(env)) return json({ error: 'Video playback is not set up.' }, 503);
    const t = await env.DB.prepare('SELECT stream_uid FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(clip, data.auth.org.id).first();
    if (!t || !t.stream_uid) return json({ error: 'Not found.' }, 404);
    try {
        const res = await fetch(`${base(env)}/${encodeURIComponent(t.stream_uid)}/token`, { method: 'POST', headers: headers(env), body: JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }) });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out || !out.result || !out.result.token) return json({ error: 'The video is not ready to play yet. Try again in a minute.' }, 502);
        return json({ url: `https://iframe.videodelivery.net/${out.result.token}` }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) { console.error('stream token failed', e && e.message); return json({ error: 'The video could not be loaded.' }, 502); }
}

export async function onRequestPatch({ request, env, data }) {
    try {
        if (!streamConfigured(env)) return json({ error: 'Large video upload is not set up.' }, 503);
        let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
        const clipId = String((b && b.clipId) || ''), uid = String((b && b.uid) || '');
        if (!clipId || !/^[a-f0-9]{32}$/i.test(uid)) return json({ error: 'Missing clip or video.' }, 400);
        const orgId = data.auth.org.id;
        const t = await env.DB.prepare("SELECT id FROM audio_transcripts WHERE id = ? AND org_id = ? AND kind = 'video'").bind(clipId, orgId).first();
        if (!t) return json({ error: 'Not found.' }, 404);
        const res = await fetch(`${base(env)}/${uid}`, { headers: headers(env) });
        const out = await res.json().catch(() => null);
        if (!res.ok || !out || !out.result || !out.result.meta || out.result.meta.org !== orgId) return json({ error: 'That video was not uploaded by this organisation.' }, 403);
        await env.DB.prepare('UPDATE audio_transcripts SET stream_uid = ? WHERE id = ? AND org_id = ?').bind(uid, clipId, orgId).run();
        return json({ ok: true });
    } catch (e) {
        console.error('stream link failed', (e && e.stack) || e);
        return json({ error: 'The video could not be saved.' }, 500);
    }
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
