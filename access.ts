// The request-early-access dialog on the landing page: a visitor with no invite code leaves a work email and the kind of team they are on.
// Unlike the rest of the landing script this sends something (to /api/auth/waitlist), so it lives in its own file.

export function initAccess(page: ParentNode): void {
    const dlg = page.querySelector<HTMLDialogElement>('#access-dialog');
    if (dlg) {
        const form = dlg.querySelector<HTMLFormElement>('#access-form')!, done = dlg.querySelector<HTMLElement>('#access-done')!, msg = dlg.querySelector<HTMLElement>('#access-msg')!;
        const email = dlg.querySelector<HTMLInputElement>('#access-email')!, role = dlg.querySelector<HTMLSelectElement>('#access-role')!, consent = dlg.querySelector<HTMLInputElement>('#access-consent')!;
        const submit = dlg.querySelector<HTMLButtonElement>('#access-submit')!;
        page.querySelectorAll('[data-request-access]').forEach((b) => b.addEventListener('click', () => {
            form.hidden = false; done.hidden = true; msg.textContent = '';
            if (typeof dlg.showModal === 'function') { dlg.showModal(); email.focus(); }
            else (page.querySelector('[data-launch]') as HTMLElement | null)?.click(); // very old browsers: the sign-in dialog still explains the invite
        }));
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
                const res = await fetch('/api/auth/waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' }, body: JSON.stringify({ email: email.value.trim(), role: role.value, acceptTerms: true }) });
                const body = await res.json().catch(() => ({}));
                if (!res.ok) { msg.textContent = body.error || 'Something went wrong. Try again in a moment.'; return; }
                (dlg.querySelector('#access-done-email') as HTMLElement).textContent = email.value.trim();
                form.hidden = true; done.hidden = false;
            } catch { msg.textContent = 'Could not reach the server. Check your connection and try again.'; }
            finally { submit.disabled = false; }
        });
    }
}
