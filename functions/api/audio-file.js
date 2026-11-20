import { json } from '../_lib/intel.js';
import { isTenantKey, tenantKey } from '../_lib/tenant.js';

export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v'];

// POST /api/audio-file?id=...  (body: the original video, up to 50 MB) -> keeps the video of a video clip so it can be played back.
// GET /api/audio-file?id=...[&video=1]  -> the audio of one of this organisation's clips, streamed through the signed-in session so the file is never public.
// Supports "Range" requests, which is what lets a player seek to any point without downloading the whole clip.
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const q = new URL(request.url).searchParams, id = q.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    if (!env.REPORTS) return json({ error: 'Audio storage is not enabled.' }, 503);
    const t = await env.DB.prepare('SELECT audio_key, video_key FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    const fileKey = q.get('video') ? t && t.video_key : t && t.audio_key;
    if (!fileKey || !isTenantKey(data, fileKey)) return json({ error: 'Not found.' }, 404);

    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
    const head = await env.REPORTS.head(fileKey);
    if (!head) return json({ error: 'Not found.' }, 404);
    const size = head.size, type = (head.httpMetadata && head.httpMetadata.contentType) || 'audio/mpeg';
    const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' };
    if (!range) {
        const obj = await env.REPORTS.get(fileKey);
        return new Response(obj.body, { headers: { ...base, 'Content-Length': String(size) } });
    }
    let start = range[1] === '' ? Math.max(0, size - Number(range[2] || 0)) : Number(range[1]);
    let end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
    if (!(start <= end) || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const obj = await env.REPORTS.get(fileKey, { range: { offset: start, length: end - start + 1 } });
    return new Response(obj.body, { status: 206, headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } });
}

export async function onRequestPost({ request, env, data }) {
    try {
        const orgId = data.auth.org.id, id = new URL(request.url).searchParams.get('id');
        if (!id) return json({ error: 'Missing id.' }, 400);
        if (!env.REPORTS) return json({ error: 'Audio storage is not enabled.' }, 503);
        const type = String(request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
        if (!VIDEO_TYPES.includes(type)) return json({ error: 'Send the video as MP4, WebM or MOV.' }, 415);
        const t = await env.DB.prepare("SELECT id, kind FROM audio_transcripts WHERE id = ? AND org_id = ?").bind(id, orgId).first();
        if (!t || t.kind !== 'video') return json({ error: 'Not found.' }, 404);
        const declared = Number(request.headers.get('Content-Length') || 0);
        if (declared > MAX_VIDEO_BYTES) return json({ error: 'That video is over 50 MB, so only its sound was kept.' }, 413);
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (!bytes.length || bytes.length > MAX_VIDEO_BYTES) return json({ error: 'That video is over 50 MB, so only its sound was kept.' }, 413);
        const key = tenantKey(data, 'video', id);
        await env.REPORTS.put(key, bytes, { httpMetadata: { contentType: type } });
        await env.DB.prepare('UPDATE audio_transcripts SET video_key = ? WHERE id = ? AND org_id = ?').bind(key, id, orgId).run();
        return json({ ok: true });
    } catch (e) {
        console.error('video upload crashed', (e && e.stack) || e);
        return json({ error: 'The video could not be kept.' }, 500);
    }
}
