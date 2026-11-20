// Voice typing, inside the app: a microphone button beside the main text boxes. The browser records a short clip, PRVAiL's own
// transcription turns it into text, and the clip is thrown away. No browser or third-party speech service is involved.

export const VOICE_LANGS: { code: string; label: string }[] = [
    { code: 'en-MY', label: 'English' },
    { code: 'ms-MY', label: 'Bahasa Melayu' },
    { code: 'zh-CN', label: '中文' },
    { code: 'ta-IN', label: 'தமிழ்' },
];
export const VOICE_FIELDS = ['#content-verification-input', '#image-analysis-prompt-input', '#scenario-title-input', '#scenario-details-input', '#campaign-goal-input', '#cmp-brief', '#pt-draft', '[data-voice]'];
export const MAX_RECORD_SECONDS = 60;

/** Adds spoken words to what is already in the box, with one space between them and none at the edges. */
export function appendSpoken(existing: string, spoken: string): string {
    const add = spoken.replace(/\s+/g, ' ').trim();
    if (!add) return existing;
    if (!existing.trim()) return add;
    return existing.replace(/\s+$/, '') + ' ' + add;
}

/** A plain-words message for each way the microphone can fail to start. */
export function voiceError(name: string): string {
    switch (name) {
        case 'NotAllowedError': case 'SecurityError': return 'The microphone is blocked. Allow it for this site in your browser, then try again.';
        case 'NotFoundError': case 'OverconstrainedError': return 'No microphone was found.';
        case 'NotReadableError': return 'The microphone is being used by another app.';
        default: return 'Voice typing could not start. Please try again.';
    }
}

/** The best recording format this browser can make. Chrome and Firefox: WebM. Safari: MP4. */
export function pickMime(isSupported: (t: string) => boolean): string {
    return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => isSupported(t)) || '';
}

const LANG_KEY = 'prvail-voice-lang';
const getLang = () => { try { return localStorage.getItem(LANG_KEY) || 'en-MY'; } catch { return 'en-MY'; } };
const setLang = (v: string) => { try { localStorage.setItem(LANG_KEY, v); } catch { /* not saved */ } };
const MIC = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>';

/** Sends one recording for transcription and returns the text. Supplied by the app, which owns sign-in and error handling. */
export type SendSpeech = (clip: Blob, language: string) => Promise<string>;

export function initVoice(send: SendSpeech, notify: (message: string, error?: boolean) => void) {
    if (!navigator.mediaDevices?.getUserMedia || typeof (window as any).MediaRecorder === 'undefined') return;
    let busy = false;

    const attach = (field: HTMLInputElement | HTMLTextAreaElement) => {
        if (field.dataset.voiceReady) return;
        field.dataset.voiceReady = '1';
        const wrap = document.createElement('div');
        wrap.className = 'voice';
        const id = (field.id || 'voice') + '-lang';
        wrap.innerHTML = `<button type="button" class="btn btn--secondary voice__btn" aria-pressed="false" title="Speak instead of typing. PRVAiL turns your voice into text and does not keep the recording.">${MIC}<span>Speak</span></button><label class="sr-only" for="${id}">Speech language</label><select class="form-select voice__lang" id="${id}">${VOICE_LANGS.map((l) => `<option value="${l.code}">${l.label}</option>`).join('')}</select><span class="voice__status text-secondary" role="status" aria-live="polite"></span>`;
        field.insertAdjacentElement('afterend', wrap);
        const btn = wrap.querySelector('button') as HTMLButtonElement, sel = wrap.querySelector('select') as HTMLSelectElement;
        const status = wrap.querySelector('.voice__status') as HTMLElement, label = btn.querySelector('span') as HTMLElement;
        sel.value = getLang();
        sel.addEventListener('change', () => setLang(sel.value));
        let recorder: any = null, timer = 0;
        const idle = () => { btn.disabled = false; btn.setAttribute('aria-pressed', 'false'); label.textContent = 'Speak'; status.textContent = ''; busy = false; };

        btn.addEventListener('click', async () => {
            if (recorder) { recorder.stop(); return; }
            if (busy) return;
            busy = true;
            let stream: MediaStream;
            try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
            catch (e: any) { busy = false; notify(voiceError(String(e && e.name)), true); return; }
            const mime = pickMime((t) => (window as any).MediaRecorder.isTypeSupported(t));
            const chunks: BlobPart[] = [];
            recorder = new (window as any).MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
            recorder.ondataavailable = (e: BlobEvent) => { if (e.data.size) chunks.push(e.data); };
            recorder.onstop = async () => {
                clearTimeout(timer);
                stream.getTracks().forEach((t) => t.stop());
                const type = recorder.mimeType || mime || 'audio/webm';
                recorder = null;
                btn.disabled = true; label.textContent = 'Transcribing…'; status.textContent = 'Turning your voice into text…';
                try {
                    const text = await send(new Blob(chunks, { type }), sel.value);
                    field.value = appendSpoken(field.value, text);
                    field.dispatchEvent(new Event('input', { bubbles: true }));
                    field.dispatchEvent(new Event('change', { bubbles: true }));
                    field.focus();
                } catch (e: any) { notify(e && e.message ? e.message : 'Voice typing failed. Please try again.', true); }
                idle();
            };
            recorder.start();
            btn.setAttribute('aria-pressed', 'true'); label.textContent = 'Stop'; status.textContent = 'Listening… press Stop when done';
            timer = window.setTimeout(() => recorder && recorder.stop(), MAX_RECORD_SECONDS * 1000);
        });
    };

    const scan = () => document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(VOICE_FIELDS.join(',')).forEach(attach);
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    scan();
}
