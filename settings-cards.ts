// Two owner cards for Settings: API keys (read-only access for other tools) and Spike alert rules. Built with DOM calls, not markup strings.
const api = async (url: string, method = 'GET', body?: unknown) => {
    const res = await fetch(url, { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong (HTTP ' + res.status + ').');
    return data;
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const day = (t: number | null) => (t ? new Date(t * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'never');
const card = (title: string) => { const c = el('div', 'card'); const h = el('div', 'card-body pb-0'); h.appendChild(el('h3', '', title)); const b = el('div', 'card-body'); c.append(h, b); return { c, b }; };
const field = (label: string, input: HTMLElement) => { const f = el('div', 'form-control'); const l = el('label', '', label); f.append(l, input); return f; };
const input = (type = 'text', value = '') => { const i = el('input', 'input input-bordered w-full'); i.type = type; i.value = value; return i; };
const note = (b: HTMLElement, text: string, isError = false) => { let n = b.querySelector<HTMLElement>('.sc-msg'); if (!n) { n = el('p', 'sc-msg'); n.setAttribute('role', 'status'); b.appendChild(n); } n.className = 'sc-msg ' + (isError ? 'error-message' : 'text-secondary'); n.textContent = text; };

/** Owner: create, list and revoke read-only API keys. The key is shown once, at creation. */
export async function renderKeysCard(host: HTMLElement | null): Promise<void> {
    if (!host) return;
    const { c, b } = card('API keys');
    host.replaceChildren(c);
    b.appendChild(el('p', 'text-secondary', 'Let another tool read your coverage: sectors, feed, overview, search, reports and alerts. A key can only read. It cannot change anything or see members, settings or the audit log. The key is shown once; only a fingerprint is kept.'));
    const name = input('text'); name.maxLength = 80; name.placeholder = 'The tool that will use it, e.g. Looker Studio';
    const make = el('button', 'btn btn-primary', 'Create a key'); make.type = 'button';
    const list = el('div', 'sc-list');
    b.append(field('Name', name), make, list);
    const load = async () => {
        list.replaceChildren();
        try {
            const d = await api('/api/keys');
            if (!d.keys.length) list.appendChild(el('p', 'text-secondary', 'No keys yet.'));
            for (const k of d.keys) {
                const row = el('div', 'sc-row');
                row.appendChild(el('span', '', k.name + ' · ' + k.prefix + '… · last used ' + day(k.lastUsedAt) + (k.revokedAt ? ' · revoked' : '')));
                if (!k.revokedAt) { const r = el('button', 'btn btn-outline', 'Revoke'); r.type = 'button'; r.addEventListener('click', async () => { try { await api('/api/keys?id=' + encodeURIComponent(k.id), 'DELETE'); await load(); } catch (e: any) { note(b, e.message, true); } }); row.appendChild(r); }
                list.appendChild(row);
            }
        } catch (e: any) { note(b, e.message, true); }
    };
    make.addEventListener('click', async () => {
        try {
            const d = await api('/api/keys', 'POST', { name: name.value });
            name.value = '';
            const shown = el('div', 'sc-once'); shown.appendChild(el('strong', '', 'Copy this key now. It is not shown again.'));
            const code = el('code', '', d.key); shown.appendChild(code);
            const copy = el('button', 'btn btn-outline', 'Copy'); copy.type = 'button'; copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(d.key); copy.textContent = 'Copied'; } catch { copy.textContent = 'Select and copy it'; } });
            shown.appendChild(copy); b.querySelector('.sc-once')?.remove(); list.before(shown);
            note(b, 'Send it as  Authorization: Bearer <key>  on a GET request to /api/v1/<route>.');
            await load();
        } catch (e: any) { note(b, e.message, true); }
    });
    await load();
}

/** Owner: spike alert rules, with a dry run over the past week before saving. Anyone who can write can acknowledge a firing with a note. */
export async function renderSpikesCard(host: HTMLElement | null, clients: { id: string; name: string }[], owner: boolean): Promise<void> {
    if (!host) return;
    const { c, b } = card('Spike alerts');
    host.replaceChildren(c);
    b.appendChild(el('p', 'text-secondary', 'Get an alert when stories naming a client in the last few hours reach a multiple of the usual. It is a statistical rule over stored headlines, not a judgement. Test a rule on the past week before you rely on it.'));
    const list = el('div', 'sc-list'), events = el('div', 'sc-list');
    if (owner) {
        const who = el('select', 'select select-bordered w-full'); clients.forEach((cl) => { const o = el('option', '', cl.name); o.value = cl.id; who.appendChild(o); });
        const win = input('number', '6'), mult = input('number', '3'), min = input('number', '5');
        const test = el('button', 'btn btn-outline', 'Test on the past week'); test.type = 'button';
        const save = el('button', 'btn btn-primary', 'Save rule'); save.type = 'button';
        const grid = el('div', 'cmp-fields'); grid.append(field('Client', who), field('Window (hours)', win), field('Times the usual', mult), field('At least this many stories', min));
        b.append(grid, test, ' ', save);
        const payload = () => ({ clientId: who.value, windowHours: Number(win.value), multiplier: Number(mult.value), minCount: Number(min.value) });
        test.addEventListener('click', async () => { try { const d = await api('/api/spike-rules?dry=1', 'POST', payload()); note(b, `Now: ${d.now.count} stories against a usual ${d.now.baseline} (it would fire at ${d.now.threshold}). Over the past week it would have fired ${d.lastSevenDays.wouldHaveFired} of ${d.lastSevenDays.checked} checks. Nothing was saved.`); } catch (e: any) { note(b, e.message, true); } });
        save.addEventListener('click', async () => { try { await api('/api/spike-rules', 'POST', payload()); note(b, 'Rule saved. It is checked every five minutes.'); await load(); } catch (e: any) { note(b, e.message, true); } });
    }
    b.append(list, el('h4', '', 'Recent firings'), events);
    const load = async () => {
        list.replaceChildren(); events.replaceChildren();
        try {
            const d = await api('/api/spike-rules');
            if (!d.rules.length) list.appendChild(el('p', 'text-secondary', 'No rules yet.'));
            for (const r of d.rules) {
                const row = el('div', 'sc-row');
                row.appendChild(el('span', '', `${r.clientName}: ≥ ${r.minCount} stories and ${r.multiplier}× the usual in ${r.windowHours} h` + (r.active ? '' : ' (off)')));
                if (owner) {
                    const t = el('button', 'btn btn-outline', r.active ? 'Switch off' : 'Switch on'); t.type = 'button'; t.addEventListener('click', async () => { try { await api('/api/spike-rules?id=' + encodeURIComponent(r.id), 'PATCH', { active: !r.active }); await load(); } catch (e: any) { note(b, e.message, true); } });
                    const x = el('button', 'btn btn-outline', 'Delete'); x.type = 'button'; x.addEventListener('click', async () => { try { await api('/api/spike-rules?id=' + encodeURIComponent(r.id), 'DELETE'); await load(); } catch (e: any) { note(b, e.message, true); } });
                    row.append(t, x);
                }
                list.appendChild(row);
            }
            if (!d.events.length) events.appendChild(el('p', 'text-secondary', 'Nothing has fired.'));
            for (const e of d.events) {
                const row = el('div', 'sc-row');
                row.appendChild(el('span', '', `${day(e.firedAt)} · ${e.clientName}: ${e.storyCount} stories against a usual ${e.baseline}` + (e.acknowledgedAt ? ` · acknowledged: ${e.note}` : '')));
                if (!e.acknowledgedAt) { const a = el('button', 'btn btn-outline', 'Acknowledge'); a.type = 'button'; a.addEventListener('click', async () => { const text = window.prompt('What did you do about it?'); if (!text) return; try { await api('/api/spike-rules?event=' + encodeURIComponent(e.id), 'PATCH', { note: text }); await load(); } catch (err: any) { note(b, err.message, true); } }); row.appendChild(a); }
                events.appendChild(row);
            }
        } catch (e: any) { note(b, e.message, true); }
    };
    await load();
}
