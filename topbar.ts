// Header extras: a status dot fed by the public /api/health check, and a "Full takeout" button that downloads everything the organisation
// owns through the existing owner-only export (/api/org-data). Nothing here changes what those endpoints do.
export function initTopbar(root: Document = document): void {
    const actions = root.querySelector<HTMLElement>('.header__actions');
    if (!actions || actions.querySelector('.tb-status')) return;
    const dot = document.createElement('span'); dot.className = 'tb-status'; dot.setAttribute('role', 'status'); dot.dataset.state = 'unknown'; dot.title = 'Checking the service…';
    dot.setAttribute('aria-label', 'Service status: checking');
    const take = document.createElement('button'); take.type = 'button'; take.className = 'btn btn-outline tb-takeout'; take.textContent = 'Full takeout';
    take.title = 'Download everything your organisation owns as one file (owners only)';
    actions.prepend(dot, take);
    const say = (state: string, text: string) => { dot.dataset.state = state; dot.title = text; dot.setAttribute('aria-label', 'Service status: ' + text); };
    const check = async () => {
        try {
            const r = await fetch('/api/health', { credentials: 'same-origin' }); const d = await r.json().catch(() => ({}));
            if (d.status === 'healthy') say('ok', 'All systems working'); else if (d.status === 'degraded') say('warn', 'Working, with a slower or missing optional service'); else say('bad', 'A required service is not answering');
        } catch { say('bad', 'Could not reach the service'); }
    };
    void check(); setInterval(check, 120000);
    // New coverage: the newest stored story is checked every 30 seconds while the tab is open. A pill appears when something newer arrived.
    const pill = document.createElement('button'); pill.type = 'button'; pill.className = 'btn btn-primary tb-new'; pill.hidden = true; pill.textContent = 'New coverage';
    actions.prepend(pill);
    let seen: string | null = null;
    const pulse = async () => {
        if (document.hidden) return;
        try {
            const r = await fetch('/api/feed?limit=1', { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } });
            if (!r.ok) return;
            const top = ((await r.json()).items || [])[0]; const id = top && String(top.id);
            if (!id) return;
            if (seen === null) seen = id; else if (id !== seen) pill.hidden = false;
        } catch { /* try again in 30 seconds */ }
    };
    void pulse(); setInterval(pulse, 30000);
    pill.addEventListener('click', () => { pill.hidden = true; seen = null; (document.querySelector('.sub-nav-item.active, .nav-item.active') as HTMLElement | null)?.click(); void pulse(); });
    take.addEventListener('click', async () => {
        take.disabled = true; const was = take.textContent;
        try {
            const res = await fetch('/api/org-data', { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } });
            if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || 'Only an owner can download the takeout.'); }
            const blob = await res.blob(), a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'prvail-export.json';
            document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            take.textContent = 'Downloaded';
        } catch (e: any) { take.textContent = 'Owners only'; take.title = e.message; }
        setTimeout(() => { take.textContent = was; take.disabled = false; }, 2500);
    });
}
