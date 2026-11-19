import { json } from '../_lib/intel.js';

const SENTIMENTS = ['Positive', 'Neutral', 'Negative'];
const parseSegments = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

// GET /api/audio             -> this organisation's audio clips, newest first, each with its number of mentions
// GET /api/audio?id=...      -> one clip: its transcript segments and its mentions in time order
// The sentiment on a mention is an AI estimate with a confidence, not a fact. The audio itself is at /api/audio-file?id=...
export async function onRequestGet({ request, env, data }) {
    const orgId = data.auth.org.id;
    const id = new URL(request.url).searchParams.get('id');
    if (!id) {
        const { results } = await env.DB.prepare(
            `SELECT t.id, t.source, t.language, t.duration_sec AS durationSec, t.created_at AS createdAt, (t.audio_key IS NOT NULL) AS hasAudio,
                    (SELECT COUNT(*) FROM audio_mentions m WHERE m.transcript_id = t.id AND m.org_id = t.org_id) AS mentions
             FROM audio_transcripts t WHERE t.org_id = ? ORDER BY t.created_at DESC LIMIT 100`,
        ).bind(orgId).all();
        return json({ transcripts: results.map((r) => ({ ...r, hasAudio: !!r.hasAudio })) }, 200, { 'Cache-Control': 'no-store' });
    }
    const t = await env.DB.prepare('SELECT id, source, language, duration_sec AS durationSec, segments, created_at AS createdAt, (audio_key IS NOT NULL) AS hasAudio FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(id, orgId).first();
    if (!t) return json({ error: 'Not found.' }, 404);
    const { results } = await env.DB.prepare('SELECT id, entity, context, start_sec AS startSec, sentiment, confidence FROM audio_mentions WHERE transcript_id = ? AND org_id = ? ORDER BY start_sec LIMIT 500').bind(id, orgId).all();
    const mentions = results.map((m) => ({ ...m, sentiment: SENTIMENTS.includes(m.sentiment) ? m.sentiment : 'Neutral' }));
    return json({ transcript: { id: t.id, source: t.source, language: t.language, durationSec: t.durationSec, createdAt: t.createdAt, hasAudio: !!t.hasAudio, segments: parseSegments(t.segments) }, mentions }, 200, { 'Cache-Control': 'no-store' });
}
