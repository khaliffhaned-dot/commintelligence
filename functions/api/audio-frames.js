import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { clientScope } from '../_lib/clientaccess.js';
import { sniffImageMime } from '../_lib/imagetype.js';
import { MAX_FRAMES, MAX_FRAME_CHARS, findScreenMentions } from '../_lib/audio.js';
import { buildVisual, readFrameFull } from '../_lib/video-visual.js';

// POST /api/audio-frames?id=...   { frames: [{ t: seconds, data: "<base64 JPEG>" }] }   (up to 6 frames, taken from a video clip in the browser)
// Reads on-screen text and logos in each frame and adds a mention wherever one of this organisation's clients is named or shown.
// Each frame also gets a full visual analysis (scene, text, risk checks); the frames are combined and stored on the clip (see video-visual.js).
// These mentions are marked as seen on screen and carry no sentiment rating: a logo or a caption does not say how a brand is spoken of.
export async function onRequestPost({ request, env, data }) {
    try {
        const auth = data.auth, orgId = auth.org.id;
        const id = new URL(request.url).searchParams.get('id');
        if (!id) return json({ error: 'Missing id.' }, 400);
        let b; try { b = await request.json(); } catch { return json({ error: 'Send JSON: { "frames": [...] }.' }, 400); }
        const t = await env.DB.prepare('SELECT id, kind, duration_sec AS durationSec FROM audio_transcripts WHERE id = ? AND org_id = ?').bind(id, orgId).first();
        if (!t) return json({ error: 'Not found.' }, 404);
        if (t.kind !== 'video') return json({ error: 'Only video clips have frames.' }, 400);
        const frames = Array.isArray(b && b.frames) ? b.frames : [];
        if (!frames.length || frames.length > MAX_FRAMES) return json({ error: `Send 1 to ${MAX_FRAMES} frames.` }, 400);
        const clean = [];
        for (const f of frames) {
            const time = Number(f && f.t), data = String((f && f.data) || '');
            if (!Number.isFinite(time) || time < 0 || time > t.durationSec + 5 || !data || data.length > MAX_FRAME_CHARS) return json({ error: 'A frame is not valid.' }, 400);
            let bytes; try { bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0)); } catch { return json({ error: 'A frame is not valid.' }, 400); }
            if (sniffImageMime(bytes) !== 'image/jpeg') return json({ error: 'Frames must be JPEG images.' }, 415);
            // A small preview of the frame is kept with the analysis so the report can show what was looked at. It must be a small JPEG.
            let thumb = String((f && f.thumb) || '');
            if (thumb) { try { if (thumb.length > 60000 || sniffImageMime(Uint8Array.from(atob(thumb), (c) => c.charCodeAt(0))) !== 'image/jpeg') thumb = ''; } catch { thumb = ''; } }
            clean.push({ t: Math.round(time * 10) / 10, uri: `data:image/jpeg;base64,${data}`, thumb });
        }
        if (!(await allowAttempt(env, `frames:${orgId}`, 20, 3600))) return json({ error: 'Too many requests. Try again later.' }, 429);
        const quota = await consume(env, auth, 'ai_request');
        if (!quota.ok) return limitResponse(quota, 'ai_request');

        const read = await Promise.all(clean.map(async (f) => ({ t: f.t, thumb: f.thumb, ...(await readFrameFull(env, f.uri, orgId)) })));
        const seen = read.map((r) => ({ t: r.t, seen: r.seen }));
        const visual = buildVisual(read);
        const sc = clientScope(auth, 'c.id');
        const clients = (await env.DB.prepare(`SELECT c.id, c.name, c.watchlist FROM clients c WHERE c.org_id = ? AND c.archived_at IS NULL AND ${sc.clause} LIMIT 100`).bind(orgId, ...sc.args).all()).results;
        const found = findScreenMentions(seen, clients);
        const stmts = [env.DB.prepare("DELETE FROM audio_mentions WHERE transcript_id = ? AND org_id = ? AND via = 'screen'").bind(id, orgId)];
        for (const m of found) stmts.push(env.DB.prepare("INSERT INTO audio_mentions (id, org_id, transcript_id, entity, context, start_sec, sentiment, confidence, via) VALUES (?,?,?,?,?,?,?,?,'screen')").bind(crypto.randomUUID(), orgId, id, m.entity, m.context, m.startSec, m.sentiment, m.confidence));
        stmts.push(env.DB.prepare('UPDATE audio_transcripts SET visual = ? WHERE id = ? AND org_id = ?').bind(visual ? JSON.stringify(visual) : null, id, orgId));
        await env.DB.batch(stmts);
        return json({ ok: true, framesRead: seen.length, framesWithText: seen.filter((s) => s.seen.length).length, mentions: found.length, visual: !!visual });
    } catch (e) {
        console.error('audio frames crashed', (e && e.stack) || e);
        return json({ error: 'The video frames could not be read. Please try again.' }, 500);
    }
}
