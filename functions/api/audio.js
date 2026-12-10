import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { clientScope } from '../_lib/clientaccess.js';
import { tenantKey } from '../_lib/tenant.js';
import { deleteStreamVideo } from './stream.js';
import { fetchMedia } from '../_lib/media-link.js';
import { AUDIO_TYPES, MAX_AUDIO_BYTES, findAudioMentions, parseTranscription, rateMentions, summarizeClip, transcribe } from '../_lib/audio.js';

const SENTIMENTS = ['Positive', 'Neutral', 'Negative'];
const LANGUAGES = ['auto', 'en', 'ms', 'zh', 'ta'];
const parseSegments = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// GET    /api/audio             -> this organisation's audio clips, newest first, each with its number of mentions
// GET    /api/audio?id=...      -> one clip: its transcript segments and its mentions in time order
// POST   /api/audio?source=...&language=auto|en|ms|zh|ta[&kind=video]   (body: the audio file itself, up to 8 MB; for a video, the sound taken from it)
//                               -> stores the clip, transcribes it, finds mentions of this organisation's clients and rates each one
// POST   /api/audio?url=https://...[&source=...&language=...]   (no body) -> the same, from a direct link to an audio or video file (not a video-site page)
// DELETE /api/audio?id=...      -> removes the clip, its transcript and its mentions
// The sentiment on a mention is an AI estimate with a confidence, not a fact. The audio itself is at /api/audio-file?id=...
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) {
        const { results } = await env.DB.prepare(
            `SELECT t.id, t.source, t.kind, t.language, t.duration_sec AS durationSec, t.created_at AS createdAt, (t.audio_key IS NOT NULL) AS hasAudio,
                    (SELECT COUNT(*) FROM audio_mentions m WHERE m.transcript_id = t.id AND m.org_id = t.org_id) AS mentions
             FROM audio_transcripts t WHERE t.org_id = ? ORDER BY t.created_at DESC LIMIT 100`,
        ).bind(orgId).all();
        return json({ transcripts: results.map((r) => ({ ...r, hasAudio: !!r.hasAudio })), maxBytes: MAX_AUDIO_BYTES }, 200, { 'Cache-Control': 'no-store' });
    }
    const t = await env.DB.prepare('SELECT id, source, kind, language, summary, topics, duration_sec AS durationSec, segments, created_at AS createdAt, (audio_key IS NOT NULL) AS hasAudio, (video_key IS NOT NULL) AS hasVideo, (stream_uid IS NOT NULL) AS hasStream, visual FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!t) return json({ error: 'Not found.' }, 404);
    const { results } = await env.DB.prepare('SELECT id, entity, context, start_sec AS startSec, sentiment, confidence, via FROM audio_mentions WHERE transcript_id = ? AND org_id = ? ORDER BY start_sec LIMIT 500').bind(id, orgId).all();
    const mentions = results.map((m) => ({ ...m, sentiment: SENTIMENTS.includes(m.sentiment) ? m.sentiment : 'Neutral' }));
    return json({ transcript: { id: t.id, source: t.source, kind: t.kind, summary: t.summary || null, topics: parseSegments(t.topics), language: t.language, durationSec: t.durationSec, createdAt: t.createdAt, hasAudio: !!t.hasAudio, hasVideo: !!t.hasVideo, hasStream: !!t.hasStream, segments: parseSegments(t.segments), visual: (() => { try { const v = JSON.parse(t.visual || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; } })() }, mentions }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    try {
        return await upload({ request, env, data });
    } catch (e) {
        console.error('audio upload crashed', (e && e.stack) || e);
        return json({ error: 'The clip could not be processed. Please try again.' }, 500);
    }
}

async function upload({ request, env, data }) {
    const auth = data.auth, orgId = auth.org.id;
    const u = new URL(request.url);
    const link = u.searchParams.get('url');
    let type = String(request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (!link && !AUDIO_TYPES.includes(type)) return json({ error: 'Send an audio file (MP3, M4A, WAV, OGG, WebM or FLAC).' }, 415);
    let source = clip(u.searchParams.get('source'), 120);
    if (!source && !link) return json({ error: 'Say where the clip is from, for example the station or programme.' }, 400);
    const language = u.searchParams.get('language') || 'auto';
    if (!LANGUAGES.includes(language)) return json({ error: `Language must be one of: ${LANGUAGES.join(', ')}.` }, 400);
    if (!env.REPORTS) return json({ error: 'Audio storage is not enabled.' }, 503);
    if (!(await allowAttempt(env, `audio:${orgId}`, 10, 3600))) return json({ error: 'Audio limit reached (10 clips an hour). Try again later.' }, 429);

    let bytes;
    if (link) {
        try { const got = await fetchMedia(link, { max: MAX_AUDIO_BYTES }); bytes = got.bytes; type = got.type; if (!source) source = got.host; if (type.startsWith('video/')) u.searchParams.set('kind', 'video'); }
        catch (e) { return json({ error: String((e && e.message) || 'That link could not be used.') }, 400); }
    } else bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length) return json({ error: 'The file is empty.' }, 400);
    if (bytes.length > MAX_AUDIO_BYTES) return json({ error: `That clip is too large (limit ${MAX_AUDIO_BYTES / 1048576} MB).` }, 413);
    const quota = await consume(env, auth, 'audio_clip');
    if (!quota.ok) return limitResponse(quota, 'audio_clip');

    let out;
    try { out = await transcribe(env, bytes, language, orgId); }
    catch (e) { console.error('transcription failed', String((e && e.message) || e).slice(0, 160)); return json({ error: 'The clip could not be transcribed. Check that it is a playable audio file and try again.' }, 502); }
    const { segments, durationSec } = parseTranscription(out, bytes.length);
    if (!segments.length) return json({ error: 'No speech was found in that clip.' }, 422);

    const sc = clientScope(auth, 'c.id');
    const clients = (await env.DB.prepare(`SELECT c.id, c.name, c.watchlist FROM clients c WHERE c.org_id = ? AND c.archived_at IS NULL AND ${sc.clause} LIMIT 100`).bind(orgId, ...sc.args).all()).results;
    const kind = u.searchParams.get('kind') === 'video' ? 'video' : 'audio'; // a video is analysed through its sound
    const [mentions, summary] = await Promise.all([rateMentions(env, findAudioMentions(segments, clients), orgId), summarizeClip(env, segments, orgId)]);

    const id = crypto.randomUUID(), now = Math.floor(Date.now() / 1000), key = tenantKey(data, 'audio', id);
    await env.REPORTS.put(key, bytes, { httpMetadata: { contentType: type } });
    const stmts = [env.DB.prepare('INSERT INTO audio_transcripts (id, org_id, source, kind, language, duration_sec, segments, audio_key, summary, topics, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(id, orgId, source, kind, language === 'auto' ? 'auto' : language, durationSec, JSON.stringify(segments), key, summary ? summary.summary : null, JSON.stringify(summary ? summary.topics : []), now)];
    for (const m of mentions) stmts.push(env.DB.prepare('INSERT INTO audio_mentions (id, org_id, transcript_id, entity, context, start_sec, sentiment, confidence) VALUES (?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(), orgId, id, m.entity, m.context, m.startSec, m.sentiment, m.confidence));
    await env.DB.batch(stmts);
    return json({ ok: true, id, durationSec, mentions: mentions.length });
}

export async function onRequestDelete({ request, env, data }) {
    const orgId = data.auth.org.id;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return json({ error: 'Missing id.' }, 400);
    const t = await env.DB.prepare('SELECT audio_key, video_key, stream_uid FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!t) return json({ error: 'Not found.' }, 404);
    if (t.stream_uid) await deleteStreamVideo(env, t.stream_uid);
    if (t.video_key && env.REPORTS) { try { await env.REPORTS.delete(t.video_key); } catch (e) { console.error('video file not removed', e && e.message); } }
    if (t.audio_key && env.REPORTS) { try { await env.REPORTS.delete(t.audio_key); } catch (e) { console.error('audio file not removed', e && e.message); } }
    await env.DB.batch([env.DB.prepare('DELETE FROM audio_mentions WHERE transcript_id = ? AND org_id = ?').bind(id, orgId), env.DB.prepare('DELETE FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(id, orgId)]);
    return json({ ok: true });
}
