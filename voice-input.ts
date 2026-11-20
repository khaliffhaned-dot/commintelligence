// Voice input: a microphone button beside the main text boxes, so a comms officer can speak instead of type.
// It uses the browser's own speech recognition. PRVAiL receives and stores only the resulting text, never the audio.
// Browsers without it (for example Firefox) simply do not show the button.

export const VOICE_LANGS: { code: string; label: string }[] = [
    { code: 'en-MY', label: 'English' },
    { code: 'ms-MY', label: 'Bahasa Melayu' },
    { code: 'zh-CN', label: '中文' },
    { code: 'ta-IN', label: 'தமிழ்' },
];
export const VOICE_FIELDS = ['#content-verification-input', '#image-analysis-prompt-input', '#scenario-title-input', '#scenario-details-input', '#campaign-goal-input', '#cmp-brief', '#pt-draft', '[data-voice]'];

/** Adds spoken words to what is already in the box, with one space between them and none at the edges. */
export function appendSpoken(existing: string, spoken: string): string {
    const add = spoken.replace(/\s+/g, ' ').trim();
    if (!add) return existing;
    if (!existing.trim()) return add;
    return existing.replace(/\s+$/, '') + ' ' + add;
}

/** A plain-words message for each way recognition can fail, or null when nothing needs saying. */
export function voiceError(code: string): string | null {
    switch (code) {
        case 'not-allowed': case 'service-not-allowed': return 'The microphone is blocked. Allow it for this site in your browser, then try again.';
        case 'audio-capture': return 'No microphone was found.';
        case 'network': return 'Voice input needs an internet connection.';
        case 'language-not-supported': return 'That language is not available for voice input in this browser.';
        case 'no-speech': case 'aborted': return null;
        default: return 'Voice input stopped. Please try again.';
    }
}

const LANG_KEY = 'prvail-voice-lang';
const getLang = () => { try { return localStorage.getItem(LANG_KEY) || 'en-MY'; } catch { return 'en-MY'; } };
const setLang = (v: string) => { try { localStorage.setItem(LANG_KEY, v); } catch { /* not saved */ } };
const MIC = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>';

export function initVoice(notify: (message: string, error?: boolean) => void) {
    const Rec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Rec) return;
    let live: { rec: any; stop: () => void } | null = null;

    const attach = (field: HTMLInputElement | HTMLTextAreaElement) => {
        if (field.dataset.voiceReady) return;
        field.dataset.voiceReady = '1';
        const wrap = document.createElement('div');
        wrap.className = 'voice';
        wrap.innerHTML = `<button type="button" class="btn btn--secondary voice__btn" aria-pressed="false" title="Speak instead of typing. Your browser turns your voice into text; PRVAiL keeps only the text.">${MIC}<span>Speak</span></button><label class="sr-only" for="${(field.id || 'voice') + '-lang'}">Speech language</label><select class="form-select voice__lang" id="${(field.id || 'voice') + '-lang'}">${VOICE_LANGS.map((l) => `<option value="${l.code}">${l.label}</option>`).join('')}</select><span class="voice__status text-secondary" role="status" aria-live="polite"></span>`;
        field.insertAdjacentElement('afterend', wrap);
        const btn = wrap.querySelector('button') as HTMLButtonElement, sel = wrap.querySelector('select') as HTMLSelectElement, status = wrap.querySelector('.voice__status') as HTMLElement;
        sel.value = getLang();
        sel.addEventListener('change', () => setLang(sel.value));

        btn.addEventListener('click', () => {
            if (live) { live.stop(); return; }
            const rec = new Rec();
            rec.lang = sel.value; rec.continuous = true; rec.interimResults = true;
            let base = field.value, finals = '';
            const stop = () => { try { rec.stop(); } catch { /* already stopped */ } };
            rec.onresult = (e: any) => {
                let interim = '';
                for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) finals += ' ' + t; else interim += t; }
                field.value = appendSpoken(appendSpoken(base, finals), interim);
                field.dispatchEvent(new Event('input', { bubbles: true }));
            };
            rec.onerror = (e: any) => { const m = voiceError(String(e.error || '')); if (m) notify(m, true); };
            rec.onend = () => { live = null; btn.setAttribute('aria-pressed', 'false'); btn.querySelector('span')!.textContent = 'Speak'; status.textContent = ''; field.dispatchEvent(new Event('change', { bubbles: true })); };
            try {
                rec.start();
                live = { rec, stop };
                btn.setAttribute('aria-pressed', 'true'); btn.querySelector('span')!.textContent = 'Stop'; status.textContent = 'Listening…';
            } catch { notify('Voice input could not start. Please try again.', true); }
        });
    };

    const scan = () => document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(VOICE_FIELDS.join(',')).forEach(attach);
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
    scan();
}
