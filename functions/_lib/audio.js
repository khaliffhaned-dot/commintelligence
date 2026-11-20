// Audio coverage pipeline: a clip is stored, transcribed, searched for the brands the organisation follows, and each mention is rated.
import { runAIDetailed } from './airun.js';
import { extractJson } from './intel.js';
import { compile, parseStored, withClientName } from './watchlist.js';

export const MAX_AUDIO_BYTES = 8 * 1024 * 1024; // the API refuses larger requests before reading them
export const AUDIO_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/flac'];
export const MAX_MENTIONS = 60;
export const TRANSCRIBE_MODEL = '@cf/openai/whisper-large-v3-turbo';
export const transcribeModel = (env) => (env && env.AI_TRANSCRIBE_MODEL) || TRANSCRIBE_MODEL;
const BYTES_PER_SECOND = 16000; // a 128 kbit/s clip: only used to estimate the length when the transcript gives none

export function toBase64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }

/** What the transcription model returned, as { segments, durationSec }. Timed segments are kept; plain text is cut into sentences spread across the clip. */
export function parseTranscription(out, byteLength = 0) {
    const text = String((out && out.text) || '').trim();
    let segments = (Array.isArray(out && out.segments) ? out.segments : []).map((s) => ({ start: Math.max(0, Number(s.start) || 0), end: Number(s.end) || undefined, text: String(s.text || '').trim() })).filter((s) => s.text);
    const lastEnd = segments.length ? Number(segments[segments.length - 1].end) || segments[segments.length - 1].start : 0;
    const durationSec = Math.max(1, Math.round(lastEnd || (byteLength ? byteLength / BYTES_PER_SECOND : 0) || 1));
    if (!segments.length && text) {
        const sentences = text.match(/[^.!?。]+[.!?。]*/g)?.map((x) => x.trim()).filter(Boolean) || [text];
        segments = sentences.map((t, i) => ({ start: Math.round((i / sentences.length) * durationSec), text: t }));
    }
    return { segments: segments.slice(0, 2000), durationSec };
}

/** Where the organisation's clients are named: one mention per client term per segment, at that segment's start, in time order. */
export function findAudioMentions(segments, clients) {
    const found = [];
    for (const c of clients) {
        const re = compile(withClientName(parseStored(c.watchlist), c.name));
        if (!re.include) continue;
        for (const seg of segments) {
            const m = re.include.exec(seg.text);
            if (m && !(re.exclude && re.exclude.test(seg.text))) found.push({ entity: c.name, matched: m[0], context: seg.text.slice(0, 300), startSec: seg.start });
        }
    }
    return found.sort((a, b) => a.startSec - b.startSec).slice(0, MAX_MENTIONS);
}

const SENTIMENTS = ['Positive', 'Neutral', 'Negative'];
/** Asks for the sentiment of each passage towards the brand in one call. If that fails, mentions are kept with no rating (shown as Neutral, confidence unknown). */
export async function rateMentions(env, mentions, orgId) {
    if (!mentions.length) return mentions.map((m) => ({ ...m, sentiment: 'Neutral', confidence: null }));
    try {
        const list = mentions.map((m, i) => `${i}. Brand: ${m.entity}. Passage: "${m.context}"`).join('\n');
        const prompt = `For each numbered passage from a radio or podcast transcript, say how it speaks about the brand: Positive, Neutral or Negative, with a confidence from 0 to 1. Return only JSON: {"items":[{"i":0,"sentiment":"Neutral","confidence":0.7}]}\n${list}`;
        const { result } = await runAIDetailed(env, (env && env.AI_AUDIO_SENTIMENT_MODEL) || '@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'user', content: prompt }], max_tokens: 1500, temperature: 0.2 }, 0, { task: 'audio-sentiment', orgId });
        const obj = typeof result === 'string' ? extractJson(result) : result;
        const items = Array.isArray(obj && obj.items) ? obj.items : [];
        return mentions.map((m, i) => {
            const it = items.find((x) => Number(x.i) === i) || {};
            const c = Number(it.confidence);
            return { ...m, sentiment: SENTIMENTS.includes(it.sentiment) ? it.sentiment : 'Neutral', confidence: SENTIMENTS.includes(it.sentiment) && Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : null };
        });
    } catch (e) {
        console.warn('audio sentiment failed', String((e && e.message) || e).slice(0, 120));
        return mentions.map((m) => ({ ...m, sentiment: 'Neutral', confidence: null }));
    }
}

export async function transcribe(env, bytes, language, orgId) {
    const input = { audio: toBase64(bytes) };
    if (language && language !== 'auto') input.language = language;
    const { result } = await runAIDetailed(env, transcribeModel(env), input, 0, { task: 'audio-transcribe', orgId });
    return typeof result === 'string' ? { text: result } : result;
}

/** A two-sentence summary and up to five topics for the whole clip, from its transcript. Null if the AI is unavailable: the clip is kept without them. */
export async function summarizeClip(env, segments, orgId) {
    try {
        const text = segments.map((s) => s.text).join(' ').slice(0, 6000);
        const prompt = `Summarise this broadcast or podcast transcript for a PR team in at most two plain sentences, and list up to five short topic names. Do not add facts that are not in the text. Return only JSON: {"summary":"...","topics":["..."]}\n\nTranscript:\n${text}`;
        const { result } = await runAIDetailed(env, (env && env.AI_AUDIO_SENTIMENT_MODEL) || '@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'user', content: prompt }], max_tokens: 400, temperature: 0.2 }, 0, { task: 'audio-summary', orgId });
        const obj = typeof result === 'string' ? extractJson(result) : result;
        const summary = String((obj && obj.summary) || '').replace(/\s+/g, ' ').trim().slice(0, 500);
        const topics = (Array.isArray(obj && obj.topics) ? obj.topics : []).map((t) => String(t).replace(/\s+/g, ' ').trim().slice(0, 40)).filter(Boolean).slice(0, 5);
        return summary || topics.length ? { summary: summary || null, topics } : null;
    } catch (e) {
        console.warn('audio summary failed', String((e && e.message) || e).slice(0, 120));
        return null;
    }
}

// --- Video frames: text and logos seen on screen ---
export const MAX_FRAMES = 6;
export const MAX_FRAME_CHARS = 600000; // base64 characters per frame
const FRAME_PROMPT = 'Look at this video frame. List any text clearly visible on screen (headlines, captions, lower-thirds, signs) and any company or brand logos you can clearly identify. Do not guess: leave a list empty if you are not sure. Return only JSON: {"text":["..."],"logos":["..."]}';

/** Reads one frame with a single vision model. Returns the strings seen (text and logo names), or [] if the model could not answer. */
export async function readFrame(env, dataUri, orgId) {
    try {
        const { askModels, visionModels } = await import('./vision-models.js');
        const r = await askModels(env, { prompt: FRAME_PROMPT, image: dataUri, task: 'audio-frame', orgId, maxTokens: 500, expectJson: true, only: [visionModels(env)[0]] });
        const a = r.answers[0];
        const obj = a && (a.json || (() => { try { return extractJson(a.text); } catch { return null; } })());
        const list = (v) => (Array.isArray(v) ? v : []).map((x) => String(x).replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean).slice(0, 12);
        return obj ? [...list(obj.text), ...list(obj.logos)] : [];
    } catch (e) { console.warn('frame read failed', String((e && e.message) || e).slice(0, 100)); return []; }
}

/** Where a client is named in what was seen on screen: one mention per client per frame, at that frame's time. Sentiment is not rated from a picture. */
export function findScreenMentions(frames, clients) {
    const out = [];
    for (const c of clients) {
        const re = compile(withClientName(parseStored(c.watchlist), c.name));
        if (!re.include) continue;
        for (const f of frames) {
            const hit = f.seen.find((s) => re.include.test(s) && !(re.exclude && re.exclude.test(s)));
            if (hit) out.push({ entity: c.name, context: `On screen: ${hit}`.slice(0, 300), startSec: f.t, sentiment: 'Neutral', confidence: null });
        }
    }
    return out.sort((a, b) => a.startSec - b.startSec);
}
