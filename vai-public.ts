// V.Ai on the landing page: a floating button that opens a small chat about PRVAiL itself.
// It is built only when the button is first used, so it adds nothing to the page's first load. Each question is one GET to
// /api/public/vai (the public area is read-only); there is no history, no account and nothing about anyone's data in it.
// The picture on the button is /vai.png when that file exists; until then the button shows the name.

export const SUGGESTIONS = ['What does PRVAiL do?', 'How do I get access?', 'Which outlets and languages do you cover?'];

export function fabContent(doc: Document): HTMLElement {
    const span = doc.createElement('span');
    span.className = 'vai-fab__face';
    const img = doc.createElement('img');
    img.src = '/vai.png'; img.alt = ''; img.width = 56; img.height = 56; img.decoding = 'async';
    img.addEventListener('error', () => img.remove(), { once: true });
    const name = doc.createElement('span'); name.className = 'vai-fab__name'; name.textContent = 'V.Ai';
    span.append(name, img);
    return span;
}

export async function askPublic(q: string, fetchFn: typeof fetch = fetch): Promise<string> {
    const res = await fetchFn('/api/public/vai?q=' + encodeURIComponent(q.slice(0, 300)), { credentials: 'omit' });
    let body: any = {};
    try { body = await res.json(); } catch { /* not JSON */ }
    if (!res.ok || !body.answer) throw new Error(body.error || 'V.Ai could not answer just now. Write to hello@peranti.app.');
    return String(body.answer);
}

export function initPublicVai(root: ParentNode = document): void {
    const host = (root as Document).getElementById ? (root as Document).getElementById('landing-page') : null;
    if (!host || host.querySelector('.vai-fab')) return;
    const doc = host.ownerDocument;
    const fab = doc.createElement('button');
    fab.type = 'button'; fab.className = 'vai-fab'; fab.setAttribute('aria-label', 'Chat with V.Ai'); fab.setAttribute('aria-expanded', 'false'); fab.setAttribute('aria-controls', 'vai-panel');
    fab.append(fabContent(doc));
    host.append(fab);

    let panel: HTMLElement | null = null;
    const close = () => { if (!panel) return; panel.hidden = true; fab.setAttribute('aria-expanded', 'false'); fab.focus(); };
    const build = () => {
        const p = doc.createElement('section');
        p.id = 'vai-panel'; p.className = 'vai-panel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'V.Ai');
        p.innerHTML = `<header class="vai-panel__head"><strong>V.Ai</strong><button type="button" class="vai-panel__close" aria-label="Close the chat">×</button></header>
            <div class="vai-panel__log" role="log" aria-live="polite" aria-label="Conversation"><p class="vai-msg vai-msg--bot">Hi, I am V.Ai. Ask me about PRVAiL: what it does, what it covers, how beta access works.</p></div>
            <div class="vai-panel__chips"></div>
            <form class="vai-panel__form" novalidate><label class="sr-only" for="vai-q">Your question</label><input id="vai-q" class="vai-panel__input" maxlength="300" autocomplete="off" placeholder="Ask about PRVAiL" /><button type="submit" class="vai-panel__send">Ask</button></form>
            <p class="vai-panel__note">About PRVAiL only. AI can be wrong: check with <a href="mailto:hello@peranti.app">hello@peranti.app</a>.</p>`;
        const log = p.querySelector<HTMLElement>('.vai-panel__log')!, input = p.querySelector<HTMLInputElement>('#vai-q')!, send = p.querySelector<HTMLButtonElement>('.vai-panel__send')!, chips = p.querySelector<HTMLElement>('.vai-panel__chips')!;
        const add = (cls: string, text: string) => { const m = doc.createElement('p'); m.className = 'vai-msg ' + cls; m.textContent = text; log.append(m); log.scrollTop = log.scrollHeight; return m; };
        const ask = async (raw: string) => {
            const q = raw.trim(); if (q.length < 2 || send.disabled) return;
            chips.remove(); input.value = ''; add('vai-msg--user', q);
            const wait = add('vai-msg--bot vai-msg--wait', 'Thinking…'); send.disabled = true;
            try { wait.textContent = await askPublic(q); wait.classList.remove('vai-msg--wait'); }
            catch (e: any) { wait.textContent = e.message; wait.classList.remove('vai-msg--wait'); wait.classList.add('vai-msg--error'); }
            finally { send.disabled = false; log.scrollTop = log.scrollHeight; input.focus(); }
        };
        SUGGESTIONS.forEach((s) => { const b = doc.createElement('button'); b.type = 'button'; b.className = 'vai-chip'; b.textContent = s; b.addEventListener('click', () => void ask(s)); chips.append(b); });
        p.querySelector('form')!.addEventListener('submit', (e) => { e.preventDefault(); void ask(input.value); });
        p.querySelector('.vai-panel__close')!.addEventListener('click', close);
        p.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Escape') close(); });
        host.append(p);
        return p;
    };
    fab.addEventListener('click', () => {
        if (panel && !panel.hidden) { close(); return; }
        panel = panel || build();
        panel.hidden = false; fab.setAttribute('aria-expanded', 'true');
        panel.querySelector<HTMLInputElement>('#vai-q')?.focus();
    });
}
