import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { transcribe } from '../_lib/audio.js';
import { track } from '../_lib/metrics.js';

export const MAX_SPEECH_BYTES = 2 * 1024 * 1024; // about a minute of speech
const TYPES = ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/x-m4a', 'video/webm', 'video/mp4'];
const LANGS = { 'en-MY': 'en', 'ms-MY': 'ms', 'zh-CN': 'zh', 'ta-IN': 'ta', en: 'en', ms: 'ms', zh: 'zh', ta: 'ta', auto: 'auto' };

// POST /api/speech?language=en-MY|ms-MY|zh-CN|ta-IN|auto  (body: a short recording, up to 2 MB) -> { text }
// Voice typing: turns what a person said into text so they do not have to type. The recording is transcribed and thrown away:
// it is not stored, and only the resulting text goes back to the browser. Counts towards the monthly "voice" allowance.
export async function onRequestPost({ request, env, data }) {
    try {
        const auth = data.auth, orgId = auth.org.id;
        const type = String(request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
        if (!TYPES.includes(type)) return json({ error: 'Send a short audio recording.' }, 415);
        const language = LANGS[new URL(request.url).searchParams.get('language') || 'auto'];
        if (!language) return json({ error: 'Language must be en-MY, ms-MY, zh-CN, ta-IN or auto.' }, 400);
        if (Number(request.headers.get('Content-Length') || 0) > MAX_SPEECH_BYTES) return json({ error: 'That recording is too long. Speak for up to a minute at a time.' }, 413);
        if (!(await allowAttempt(env, `speech:${orgId}`, 60, 3600))) return json({ error: 'Voice limit reached (60 recordings an hour). Try again later.' }, 429);
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (!bytes.length) return json({ error: 'The recording is empty.' }, 400);
        if (bytes.length > MAX_SPEECH_BYTES) return json({ error: 'That recording is too long. Speak for up to a minute at a time.' }, 413);
        const quota = await consume(env, auth, 'voice');
        if (!quota.ok) return limitResponse(quota, 'voice');
        let out;
        try { out = await transcribe(env, bytes, language, orgId); }
        catch (e) { console.error('speech failed', String((e && e.message) || e).slice(0, 160)); return json({ error: 'Your voice could not be turned into text. Please try again.' }, 502); }
        const text = String((out && out.text) || '').replace(/\s+/g, ' ').trim().slice(0, 4000);
        if (!text) return json({ error: 'No speech was heard. Move closer to the microphone and try again.' }, 422);
        track(env, 'voice_typing', [language], [bytes.length], orgId);
        return json({ text }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('speech crashed', (e && e.stack) || e);
        return json({ error: 'Voice typing is unavailable right now.' }, 500);
    }
}
