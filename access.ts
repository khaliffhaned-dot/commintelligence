// The request-early-access dialog on the landing page: a visitor with no invite code leaves a work email and the kind of team they are on.
// Unlike the rest of the landing script this sends something (to /api/auth/waitlist), so it lives in its own file.

// The bot check (Cloudflare Turnstile) is shown only when the site has a key. It loads the first time the dialog opens.
let tsWidget: string | null = null;
async function loadBotCheck(box: HTMLElement): Promise<void> {
    if (tsWidget !== null) return;
    try {
        const cfg = await (await fetch('/api/auth/config')).json();
        if (!cfg.turnstileSiteKey) return;
        if (!(window as any).turnstile) {
            await new Promise<void>((ok, no) => { const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.onload = () => ok(); s.onerror = () => no(new Error('turnstile script')); document.head.appendChild(s); });
        }
        box.hidden = false;
        tsWidget = (window as any).turnstile.render(box, { sitekey: cfg.turnstileSiteKey });
    } catch { /* the form still works where the check is off; where it is on, the server refuses and the message says so */ }
}
const botToken = (box: HTMLElement) => (box.querySelector('input[name="cf-turnstile-response"]') as HTMLInputElement | null)?.value || '';
const resetBotCheck = () => { try { if (tsWidget !== null) (window as any).turnstile?.reset(tsWidget); } catch { /* gone */ } };

export function initAccess(page: ParentNode): void {
    const dlg = page.querySelector<HTMLDialogElement>('#access-dialog');
    if (dlg) {
        const form = dlg.querySelector<HTMLFormElement>('#access-form')!, done = dlg.querySelector<HTMLElement>('#access-done')!, msg = dlg.querySelector<HTMLElement>('#access-msg')!;
        const email = dlg.querySelector<HTMLInputElement>('#access-email')!, role = dlg.querySelector<HTMLSelectElement>('#access-role')!, consent = dlg.querySelector<HTMLInputElement>('#access-consent')!;
        const submit = dlg.querySelector<HTMLButtonElement>('#access-submit')!;
        page.querySelectorAll('[data-request-access]').forEach((b) => b.addEventListener('click', () => {
            showTab('request');
            void loadBotCheck(dlg.querySelector<HTMLElement>('#access-turnstile')!);
            if (typeof dlg.showModal === 'function') { dlg.showModal(); email.focus(); }
            else (page.querySelector('[data-launch]') as HTMLElement | null)?.click(); // very old browsers: the sign-in dialog still explains the invite
        }));
        // Two tabs: ask for an invite, or enter the code you were given. The code is passed to the sign-up form for this visit only.
        const tabReq = dlg.querySelector<HTMLElement>('#access-tab-request')!, tabCode = dlg.querySelector<HTMLElement>('#access-tab-code')!;
        const codeForm = dlg.querySelector<HTMLFormElement>('#access-code-panel')!, code = dlg.querySelector<HTMLInputElement>('#access-code')!, codeMsg = dlg.querySelector<HTMLElement>('#access-code-msg')!;
        const showTab = (which: 'request' | 'code', focus = false) => {
            const isReq = which === 'request';
            tabReq.setAttribute('aria-selected', String(isReq)); tabReq.tabIndex = isReq ? 0 : -1;
            tabCode.setAttribute('aria-selected', String(!isReq)); tabCode.tabIndex = isReq ? -1 : 0;
            form.hidden = !isReq; codeForm.hidden = isReq; done.hidden = true; msg.textContent = ''; codeMsg.textContent = '';
            if (focus) (isReq ? email : code).focus();
        };
        tabReq.addEventListener('click', () => showTab('request', true));
        tabCode.addEventListener('click', () => showTab('code', true));
        [tabReq, tabCode].forEach((t) => t.addEventListener('keydown', (e) => { const k = (e as KeyboardEvent).key; if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); showTab(t === tabReq ? 'code' : 'request', true); } }));
        codeForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const v = code.value.trim().toUpperCase();
            if (v.length < 4) { codeMsg.textContent = 'Enter the invite code you were given.'; code.focus(); return; }
            try { sessionStorage.setItem('prvail-invite', v); localStorage.setItem('authMode', 'signup'); } catch { /* the sign-up form simply opens without it */ }
            dlg.close();
            (page.querySelector('[data-launch]') as HTMLElement | null)?.click();
        });
        dlg.querySelectorAll('[data-access-close]').forEach((b) => b.addEventListener('click', () => dlg.close()));
        dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // a click on the dimmed area closes it
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            msg.textContent = '';
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) { msg.textContent = 'Enter a valid work email address.'; email.focus(); return; }
            if (!role.value) { msg.textContent = 'Choose the option that fits you best.'; role.focus(); return; }
            if (!consent.checked) { msg.textContent = 'Please agree to the Privacy Policy to continue.'; consent.focus(); return; }
            submit.disabled = true;
            try {
                const res = await fetch('/api/auth/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ email: email.value.trim(), role: role.value, acceptTerms: true, turnstile: botToken(dlg.querySelector<HTMLElement>('#access-turnstile')!) }) });
                const body = await res.json().catch(() => ({}));
                if (!res.ok) { msg.textContent = body.error || 'Something went wrong. Try again in a moment.'; resetBotCheck(); return; }
                (dlg.querySelector('#access-done-email') as HTMLElement).textContent = email.value.trim();
                form.hidden = true; done.hidden = false;
            } catch { msg.textContent = 'Could not reach the server. Check your connection and try again.'; }
            finally { submit.disabled = false; }
        });
    }
}
