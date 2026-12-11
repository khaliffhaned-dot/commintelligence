// Header extras: a status dot fed by the public /api/health check, and a "Full takeout" button that downloads everything the organisation
// owns through the existing owner-only export (/api/org-data). Nothing here changes what those endpoints do.
export function initTopbar(root: Document = document): void {
    const actions = root.querySelector<HTMLElement>('.header__actions');
    if (!actions || actions.querySelector('.tb-status')) return;
    const dot = document.createElement('span'); dot.className = 'tb-status'; dot.setAttribute('role', 'status'); dot.dataset.state = 'unknown'; dot.title = 'Checking the service…';
    dot.setAttribute('aria-label', 'Service status: checking');
    // The dot is not the only signal: a short word sits beside it, because colour alone leaves out colour-blind users and bright screens.
    const dotText = document.createElement('span'); dotText.className = 'tb-status__text'; dotText.textContent = 'Checking'; dotText.setAttribute('aria-hidden', 'true');
    const take = document.createElement('button'); take.type = 'button'; take.className = 'btn btn-outline tb-takeout'; take.textContent = 'Download all data';
    take.title = 'Download everything your organisation owns as one file (owners only)';
    actions.prepend(dot, dotText, take);
    const say = (state: string, text: string, short: string) => { dot.dataset.state = state; dot.title = text; dot.setAttribute('aria-label', 'Service status: ' + text); dotText.textContent = short; };
    const check = async () => {
        try {
            const r = await fetch('/api/health', { credentials: 'same-origin' }); const d = await r.json().catch(() => ({}));
            if (d.status === 'healthy') say('ok', 'All systems working', 'Live'); else if (d.status === 'degraded') say('warn', 'Working, with a slower or missing optional service', 'Slow'); else say('bad', 'A required service is not answering', 'Down');
        } catch { say('bad', 'Could not reach the service', 'Down'); }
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
    // 3R watch: a red badge when a story with heated wording about race, religion or royalty appeared in the last 24 hours.
    // 3R is Malaysian shorthand. On a phone there is no hover, so a tap opens a short explanation with a way into 3R Watch.
    const r3Wrap = document.createElement('span'); r3Wrap.className = 'tb-r3-wrap';
    const r3 = document.createElement('button'); r3.type = 'button'; r3.className = 'btn btn-outline tb-r3'; r3.hidden = true;
    r3.setAttribute('aria-expanded', 'false'); r3.setAttribute('aria-controls', 'tb-r3-pop');
    const r3Pop = document.createElement('div'); r3Pop.id = 'tb-r3-pop'; r3Pop.className = 'tb-r3-pop'; r3Pop.hidden = true;
    r3Pop.innerHTML = '<p><strong>3R</strong> means race, religion and royalty. This counts stories with heated wording about them in the last 24 hours. A mention is not a finding.</p><button type="button" class="btn btn-outline btn-sm" id="tb-r3-open">Open 3R Watch</button>';
    r3Wrap.append(r3, r3Pop);
    const closeR3 = () => { r3Pop.hidden = true; r3.setAttribute('aria-expanded', 'false'); };
    r3.addEventListener('click', (e) => { e.stopPropagation(); const open = r3Pop.hidden; r3Pop.hidden = !open; r3.setAttribute('aria-expanded', String(open)); });
    r3Pop.querySelector('#tb-r3-open')?.addEventListener('click', () => { closeR3(); (document.querySelector('[data-view="aegis-3r-view"]') as HTMLElement | null)?.click(); });
    document.addEventListener('click', (e) => { if (!r3Wrap.contains(e.target as Node)) closeR3(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeR3(); });
    actions.prepend(r3Wrap);
    const r3check = async () => {
        if (document.hidden) return;
        try { const r = await fetch('/api/r3?days=1&summary=1', { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } }); if (!r.ok) return; const n = (await r.json()).summary?.issues ?? 0; r3.hidden = n === 0; r3.textContent = '3R: ' + n; r3.title = n + ' story' + (n === 1 ? '' : 's') + ' with heated wording about race, religion or royalty in the last 24 hours. Open 3R Watch.'; r3.setAttribute('aria-label', '3R: ' + n + ' stor' + (n === 1 ? 'y' : 'ies') + ' with heated wording about race, religion or royalty in the last 24 hours. Open 3R Watch.'); } catch { /* the badge is an extra */ }
    };
    void r3check(); setInterval(r3check, 300000);
    void pulse();
    // A live socket tells the page the moment something is stored; if it cannot connect (or drops), the 30-second check takes over.
    let polling = setInterval(pulse, 30000), tries = 0;
    const listen = () => {
        if (tries >= 5 || typeof WebSocket === 'undefined') return;
        tries++;
        try {
            const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/live');
            ws.addEventListener('open', () => { tries = 0; clearInterval(polling); polling = setInterval(pulse, 300000); setInterval(() => { try { ws.send('ping'); } catch { /* closed */ } }, 45000); });
            ws.addEventListener('message', (e) => { if (String(e.data).includes('"coverage"')) pill.hidden = false; });
            ws.addEventListener('close', () => { clearInterval(polling); polling = setInterval(pulse, 30000); setTimeout(listen, 15000 * tries); });
        } catch { /* polling continues */ }
    };
    listen();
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
