// Getting the sound out of a video in the browser, so a video clip can go through the same audio pipeline. The video itself is never uploaded:
// only a small mono recording of its audio track, which keeps a clip well inside the 8 MB upload limit and keeps the file private to the person.

export const TARGET_RATE = 16000;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
/** The longest clip that fits: 16 kHz mono at 16 bits is 32,000 bytes a second. */
export const MAX_CLIP_SECONDS = Math.floor((MAX_UPLOAD_BYTES - 44) / (TARGET_RATE * 2));

/** Averages samples down to a lower rate (each new sample is the mean of the old ones it covers). Returns the input when no change is needed. */
export function downsample(samples: Float32Array, fromRate: number, toRate: number): Float32Array {
    if (toRate >= fromRate) return samples;
    const ratio = fromRate / toRate, n = Math.floor(samples.length / ratio), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const a = Math.floor(i * ratio), b = Math.min(samples.length, Math.floor((i + 1) * ratio));
        let sum = 0;
        for (let j = a; j < b; j++) sum += samples[j];
        out[i] = sum / Math.max(1, b - a);
    }
    return out;
}

/** Mixes several channels into one. */
export function toMono(channels: Float32Array[]): Float32Array {
    if (channels.length === 1) return channels[0];
    const out = new Float32Array(channels[0].length);
    for (const c of channels) for (let i = 0; i < out.length; i++) out[i] += c[i] / channels.length;
    return out;
}

/** A standard 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
    const bytes = new Uint8Array(44 + samples.length * 2), v = new DataView(bytes.buffer);
    const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return bytes;
}

export const isVideoFile = (f: { type?: string; name?: string }) => /^video\//i.test(f.type || '') || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name || '');

/** Reads a video (or audio) file with the browser's own decoder and returns a WAV of its sound. Throws a message a person can act on. */
export async function extractWav(file: File): Promise<{ wav: Uint8Array; seconds: number }> {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) throw new Error('This browser cannot read the sound from a video. Try a recent Chrome, Edge, Safari or Firefox.');
    const ctx = new Ctx();
    try {
        const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
        const seconds = decoded.duration;
        if (seconds > MAX_CLIP_SECONDS) throw new Error(`That clip is ${Math.round(seconds / 60 * 10) / 10} minutes long. Clips can be up to about ${Math.floor(MAX_CLIP_SECONDS / 60)} minutes: trim it first.`);
        const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
        return { wav: encodeWav(downsample(toMono(channels), decoded.sampleRate, TARGET_RATE), Math.min(TARGET_RATE, decoded.sampleRate)), seconds };
    } catch (e: any) {
        if (e && /minutes long/.test(e.message)) throw e;
        throw new Error('The sound could not be read from that file. Check that it is a playable video with an audio track.');
    } finally { try { ctx.close(); } catch { /* already closed */ } }
}

/** The moments to look at: `count` points spread evenly through the clip, each in the middle of its slice, so the first and last frame are not black. */
export function frameTimes(duration: number, count = 6): number[] {
    if (!(duration > 0)) return [];
    return Array.from({ length: count }, (_, i) => Math.round(((i + 0.5) / count) * duration * 10) / 10);
}

/** A few still frames from a video, as base64 JPEG (never the whole video). Never throws: if the browser cannot do it, there are simply no frames. */
const canvasW = (v: HTMLVideoElement) => v.videoWidth || 1, canvasH = (v: HTMLVideoElement) => v.videoHeight || 1;
export async function extractFrames(file: File, count = 6, maxSide = 768): Promise<{ t: number; data: string; thumb: string }[]> {
    const url = URL.createObjectURL(file);
    try {
        const v = document.createElement('video');
        v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = url;
        await new Promise<void>((ok, bad) => { v.onloadedmetadata = () => ok(); v.onerror = () => bad(new Error('video')); setTimeout(() => bad(new Error('timeout')), 15000); });
        const out: { t: number; data: string; thumb: string }[] = [];
        // A small copy of each frame travels with it, so the report can show what was looked at (about 10 KB each).
        const ts = Math.min(1, 320 / Math.max(canvasW(v), canvasH(v))), tc = document.createElement('canvas');
        tc.width = Math.max(1, Math.round(v.videoWidth * ts)); tc.height = Math.max(1, Math.round(v.videoHeight * ts));
        const tctx = tc.getContext('2d');
        const scale = Math.min(1, maxSide / Math.max(v.videoWidth || 1, v.videoHeight || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(v.videoWidth * scale)); canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx || !canvas.width) return [];
        for (const t of frameTimes(v.duration, count)) {
            await new Promise<void>((ok, bad) => { v.onseeked = () => ok(); v.onerror = () => bad(new Error('seek')); setTimeout(() => bad(new Error('timeout')), 8000); v.currentTime = t; });
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const data = canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
            let thumb = '';
            if (tctx) { tctx.drawImage(v, 0, 0, tc.width, tc.height); thumb = tc.toDataURL('image/jpeg', 0.6).split(',')[1] || ''; }
            if (data) out.push({ t, data, thumb });
        }
        return out;
    } catch { return []; }
    finally { URL.revokeObjectURL(url); }
}
