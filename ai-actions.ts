// Small AI helpers shared by the screens: put a headline into English, and explain why a story is in 3R Watch.
// Both call the server (which picks the model, checks the plan quota and rate limit) and show the answer next to the button.
// They are machine estimates and are labelled that way.

const MALAY = /\b(yang|dan|untuk|dengan|akan|dalam|kerajaan|negeri|projek|syarikat|bagi|pada|oleh|telah|kata|tidak|ini|itu|rakyat|menteri)\b/gi;

/** A best guess that a headline is not English (Chinese or Tamil script, or two or more common Malay words). */
export const isNonEnglish = (t: string): boolean => /[一-鿿]/.test(t) || /[஀-௿]/.test(t) || (String(t).match(MALAY) || []).length >= 2;

async function post(url: string, body: object): Promise<any> {
    const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { window.dispatchEvent(new CustomEvent('prvail-auth-required')); throw new Error('Your session has ended. Please sign in again.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong (HTTP ' + res.status + ').');
    return data;
}

/** Runs `job`, writing the answer (or the error) into a note placed right after `after`. One note per button; a second click toggles it. */
async function showNote(btn: HTMLElement, after: HTMLElement, cls: string, job: () => Promise<string>) {
    const old = after.nextElementSibling;
    if (old && old.classList.contains(cls)) { old.remove(); return; }
    const note = document.createElement('p');
    note.className = 'text-secondary ai-note ' + cls;
    note.setAttribute('role', 'status');
    note.textContent = 'Working…';
    after.insertAdjacentElement('afterend', note);
    (btn as HTMLButtonElement).disabled = true;
    try { note.textContent = await job(); } catch (e: any) { note.textContent = e.message; note.classList.add('error-message'); }
    (btn as HTMLButtonElement).disabled = false;
}

/** Translate a headline into English. `after` is the element the note goes under. */
export function translateHeadline(btn: HTMLElement, after: HTMLElement, text: string) {
    return showNote(btn, after, 'ai-note--tr', async () => {
        const d = await post('/api/translate', { text });
        return 'English (machine translation, read the original): ' + d.translation;
    });
}

/** Explain why a story is in 3R Watch. */
export function explainR3(btn: HTMLElement, after: HTMLElement, id: string) {
    return showNote(btn, after, 'ai-note--r3', async () => {
        const d = await post('/api/r3-explain', { id });
        return d.explanation + ' (AI estimate from the headline only. Not legal advice.)';
    });
}
