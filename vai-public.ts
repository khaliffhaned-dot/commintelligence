// V.Ai on the landing page: a floating button that opens a small chat about PRVAiL itself.
// It is built only when the button is first used, so it adds nothing to the page's first load. Each question is one GET to
// /api/public/vai (the public area is read-only); there is no history, no account and nothing about anyone's data in it.
// The button shows /vai.png (the V.Ai character in a gold tengkolok); a gold tengkolok drawn inline is the fallback.

export const SUGGESTIONS = ['What does PRVAiL do?', 'How do I get access?', 'Which outlets and languages do you cover?'];

export function fabContent(doc: Document): HTMLElement {
    // A gold tengkolok (the Malay royal headdress): a folded songket cloth with a peaked crest, with the name on its band.
    const span = doc.createElement('span');
    span.className = 'vai-fab__face';
    const gold = '<svg viewBox="0 0 68 62" width="68" height="62" aria-hidden="true" focusable="false">'
        + '<defs><linearGradient id="vai-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7dc7a"/><stop offset="0.5" stop-color="#d9a826"/><stop offset="1" stop-color="#9a6b0f"/></linearGradient></defs>'
        + '<path d="M8 36C6 22 18 10 34 9C40 3 50 2 58 5C54 13 58 24 60 36Z" fill="url(#vai-gold)" stroke="#6f4d08" stroke-width="1.2" stroke-linejoin="round"/>'
        + '<path d="M16 34C16 24 24 15 36 13M26 35C25 26 31 18 42 14M38 35C37 27 41 20 50 16M49 35C49 28 51 23 56 19" fill="none" stroke="#7a5409" stroke-width="1.1" stroke-linecap="round" opacity="0.7"/>'
        + '<path d="M4 38C4 33 14 31 34 31C54 31 64 33 64 38L64 49C64 55 50 58 34 58C18 58 4 55 4 49Z" fill="url(#vai-gold)" stroke="#6f4d08" stroke-width="1.2" stroke-linejoin="round"/>'
        + '<path d="M7 41C20 44 48 44 61 41" fill="none" stroke="#f7dc7a" stroke-width="1" opacity="0.8"/>'
        + '<text x="34" y="52" text-anchor="middle" font-family="inherit" font-size="13" font-weight="700" fill="#2f2004">V.Ai</text></svg>';
    // The picture is /vai.png (V.Ai in a gold tengkolok, background removed); the drawn tengkolok shows if it cannot load.
    const img = doc.createElement('img');
    img.src = '/vai.png?v=3'; img.alt = ''; img.width = 64; img.height = 64; img.decoding = 'async';
    img.addEventListener('error', () => { img.remove(); span.innerHTML = gold; }, { once: true });
    span.append(img);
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
