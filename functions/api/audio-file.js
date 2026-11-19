import { json } from '../_lib/intel.js';
import { isTenantKey } from '../_lib/tenant.js';

// GET /api/audio-file?id=...  -> the audio of one of this organisation's clips, streamed through the signed-in session so the file is never public.
// Supports "Range" requests, which is what lets a player seek to any point without downloading the whole clip.
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    if (!env.REPORTS) return json({ error: 'Audio storage is not enabled.' }, 503);
    const t = await env.DB.prepare('SELECT audio_key FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!t || !t.audio_key || !isTenantKey(data, t.audio_key)) return json({ error: 'Not found.' }, 404);

    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') || '');
    const head = await env.REPORTS.head(t.audio_key);
    if (!head) return json({ error: 'Not found.' }, 404);
    const size = head.size, type = (head.httpMetadata && head.httpMetadata.contentType) || 'audio/mpeg';
    const base = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' };
    if (!range) {
        const obj = await env.REPORTS.get(t.audio_key);
        return new Response(obj.body, { headers: { ...base, 'Content-Length': String(size) } });
    }
    let start = range[1] === '' ? Math.max(0, size - Number(range[2] || 0)) : Number(range[1]);
    let end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
    if (!(start <= end) || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const obj = await env.REPORTS.get(t.audio_key, { range: { offset: start, length: end - start + 1 } });
    return new Response(obj.body, { status: 206, headers: { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } });
}
