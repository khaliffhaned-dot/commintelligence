// Marketing: content calendar, campaign performance, competitor tracking, audience and content ideas.
// Plan and draft only: nothing is posted from here. Built with DOM calls (text goes in as text, never as markup).
// Coverage figures come from the stored archive; anything the AI says about audiences is labelled an estimate.
import type { CampaignModel } from './report-briefing';

const CHANNELS = ['facebook', 'instagram', 'tiktok', 'x', 'linkedin', 'youtube', 'whatsapp', 'press', 'email', 'other'];
const CH_LABEL: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', x: 'X', linkedin: 'LinkedIn', youtube: 'YouTube', whatsapp: 'WhatsApp', press: 'Press', email: 'Email', other: 'Other' };
const STATUSES: [string, string][] = [['idea', 'Idea'], ['drafting', 'Drafting'], ['ready', 'Ready'], ['posted', 'Posted']];
export type MarketingTab = 'calendar' | 'performance' | 'competitors' | 'ideas';
export interface MarketingHooks { orgName: () => string; pdf: (m: Omit<CampaignModel, 'org' | 'reference' | 'generated'>) => void | Promise<void>; }

const api = async (url: string, method = 'GET', body?: unknown) => {
    const res = await fetch(url, { method, credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 401) document.dispatchEvent(new CustomEvent('prvail-auth-required'));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong (HTTP ' + res.status + ').');
    return data;
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const btn = (label: string, cls = 'btn btn-outline', on?: () => void) => { const b = el('button', cls, label); b.type = 'button'; if (on) b.addEventListener('click', on); return b; };
const field = (label: string, input: HTMLElement) => { const f = el('div', 'form-control'); f.append(el('label', '', label), input); return f; };
const input = (type: string, value = '', max = 200) => { const i = el('input', 'input input-bordered w-full'); i.type = type; i.value = value; i.maxLength = max; return i; };
const select = (opts: [string, string][], value = '') => { const s = el('select', 'select select-bordered w-full'); for (const [v, l] of opts) { const o = el('option', '', l); o.value = v; s.appendChild(o); } s.value = value || opts[0][0]; return s; };
const note = (msg: string, cls = 'text-secondary') => el('p', cls, msg);
const ymd = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const sign = (n: number | null | undefined, unit = '%') => (n === null || n === undefined ? 'n/a' : (n > 0 ? '+' : '') + n + unit);

function header(title: string, sub: string) { const h = el('div', 'view-header'), d = el('div'); d.append(el('h2', '', title), el('p', 'text-secondary', sub)); h.appendChild(d); return h; }

/** One horizontal bar chart row set. `highlight` marks the client. */
function bars(rows: { name: string; n: number; label?: string; highlight?: boolean }[], empty: string) {
    const box = el('div', 'mk-bars');
    if (!rows.length) { box.appendChild(note(empty)); return box; }
    const max = Math.max(1, ...rows.map((r) => r.n));
    for (const r of rows) {
        const row = el('div', 'mk-bar-row'), track = el('div', 'mk-bar-track'), fill = el('div', 'mk-bar-fill' + (r.highlight ? ' mk-bar-fill--client' : ''));
        fill.style.width = Math.max(2, Math.round((r.n / max) * 100)) + '%';
        track.appendChild(fill); row.append(el('span', 'mk-bar-name', r.name), track, el('span', 'mk-bar-val', r.label ?? String(r.n)));
        box.appendChild(row);
    }
    return box;
}
function mix(s: { Positive: number; Neutral: number; Negative: number }) {
    const total = s.Positive + s.Neutral + s.Negative, wrap = el('div', 'mk-mix');
    if (!total) { wrap.appendChild(note('No tagged coverage yet.')); return wrap; }
    const strip = el('div', 'mk-mix-strip');
    for (const [k, cls] of [['Positive', 'pos'], ['Neutral', 'neu'], ['Negative', 'neg']] as const) { const seg = el('span', 'mk-mix-' + cls); seg.style.width = (s[k] / total) * 100 + '%'; seg.title = k + ': ' + s[k]; strip.appendChild(seg); }
    const legend = el('p', 'text-secondary', `Positive ${s.Positive}, neutral ${s.Neutral}, negative ${s.Negative}`);
    wrap.append(strip, legend); return wrap;
}
function spark(days: { day: string; n: number }[]) {
    const box = el('div', 'mk-spark'), max = Math.max(1, ...days.map((d) => d.n));
    for (const d of days) { const b = el('span', 'mk-spark-bar'); b.style.height = Math.max(2, Math.round((d.n / max) * 100)) + '%'; b.title = d.day + ': ' + d.n; box.appendChild(b); }
    return box;
}
const kpi = (label: string, value: string, sub = '') => { const k = el('div', 'mk-kpi'); k.append(el('div', 'mk-kpi-label', label), el('div', 'mk-kpi-value', value), el('div', 'mk-kpi-sub', sub)); return k; };

/** The client to work on: the one chosen in the app, or a picker when none is. */
async function clientPicker(container: HTMLElement, onChange: (id: string, name: string) => void): Promise<void> {
    const wrap = el('div', 'mk-picker');
    let list: { id: string; name: string }[] = [];
    try { list = (await api('/api/clients?limit=200')).clients || []; } catch (e: any) { container.appendChild(note(e.message, 'text-error')); return; }
    if (!list.length) { container.appendChild(note('Add a client first (Clients), then come back here.')); return; }
    const cur = (window as any).__prvailClientId as string | null;
    const sel = select(list.map((c) => [c.id, c.name] as [string, string]), list.some((c) => c.id === cur) ? cur! : list[0].id);
    sel.addEventListener('change', () => onChange(sel.value, sel.selectedOptions[0].textContent || ''));
    wrap.append(field('Client', sel)); container.appendChild(wrap);
    onChange(sel.value, sel.selectedOptions[0].textContent || '');
}

// ------------------------------------------------------------------ Content calendar
async function calendar(container: HTMLElement) {
    container.append(header('Content Calendar', 'Plan posts by day and channel, track each from idea to ready, and draft captions with AI. This plans and drafts only. Nothing is posted from the app.'));
    const body = el('div'); container.appendChild(body);
    let clientId = '', month = new Date(); month.setDate(1);
    const draw = async () => {
        body.replaceChildren();
        const first = new Date(month.getFullYear(), month.getMonth(), 1), last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
        const nav = el('div', 'mk-cal-nav');
        nav.append(btn('Previous', 'btn btn-outline', () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); void draw(); }), el('strong', '', month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })), btn('Next', 'btn btn-outline', () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); void draw(); }), btn('Add post', 'btn btn-primary', () => editor(null, ymd(new Date()))));
        body.appendChild(nav);
        let items: any[] = [];
        try { items = (await api(`/api/content-plan?from=${ymd(first)}&to=${ymd(last)}${clientId ? '&clientId=' + encodeURIComponent(clientId) : ''}`)).items; } catch (e: any) { body.appendChild(note(e.message, 'text-error')); return; }
        const grid = el('div', 'mk-cal');
        for (const d of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) grid.appendChild(el('div', 'mk-cal-dow', d));
        const lead = (first.getDay() + 6) % 7;
        for (let i = 0; i < lead; i++) grid.appendChild(el('div', 'mk-cal-cell mk-cal-cell--blank'));
        for (let dnum = 1; dnum <= last.getDate(); dnum++) {
            const date = ymd(new Date(month.getFullYear(), month.getMonth(), dnum)), cell = el('div', 'mk-cal-cell');
            const add = btn(String(dnum), 'mk-cal-day', () => editor(null, date)); add.title = 'Add a post on ' + date; cell.appendChild(add);
            for (const it of items.filter((x) => x.plannedOn === date)) {
                const chip = btn((CH_LABEL[it.channel] || it.channel) + ': ' + it.title, 'mk-chip mk-chip--' + it.status, () => editor(it, date)); chip.title = it.status; cell.appendChild(chip);
            }
            grid.appendChild(cell);
        }
        body.appendChild(grid);
        const counts = STATUSES.map(([s, l]) => `${l} ${items.filter((x) => x.status === s).length}`).join('  ');
        body.appendChild(note(items.length ? `This month: ${items.length} planned. ${counts}` : 'Nothing planned this month. Pick a day to add a post.'));
    };
    const editor = (it: any | null, date: string) => {
        const dlg = el('div', 'mk-editor');
        const title = input('text', it?.title || '', 200), when = input('date', it?.plannedOn || date), ch = select(CHANNELS.map((c) => [c, CH_LABEL[c]] as [string, string]), it?.channel || 'instagram'), st = select(STATUSES, it?.status || 'idea');
        const owner = input('text', it?.owner || '', 80), cap = el('textarea', 'textarea textarea-bordered w-full'); cap.rows = 5; cap.maxLength = 4000; cap.value = it?.caption || '';
        const msg = el('p', 'text-secondary');
        const draft = btn('Draft caption with AI', 'btn btn-outline', async () => {
            if (!title.value.trim()) { msg.textContent = 'Give the post a title first.'; return; }
            draft.disabled = true; msg.textContent = 'Drafting...';
            try { const r = await api('/api/marketing-brief', 'POST', { clientId, caption: { title: title.value, channel: ch.value, angle: cap.value } }); cap.value = r.caption; msg.textContent = 'Draft added. It is a starting point: check every fact before using it.'; } catch (e: any) { msg.textContent = e.message; }
            draft.disabled = false;
        });
        const save = btn('Save', 'btn btn-primary', async () => {
            save.disabled = true;
            try { const b = { title: title.value, plannedOn: when.value, channel: ch.value, status: st.value, owner: owner.value, caption: cap.value, clientId }; if (it) await api('/api/content-plan?id=' + encodeURIComponent(it.id), 'PATCH', b); else await api('/api/content-plan', 'POST', b); dlg.remove(); await draw(); } catch (e: any) { msg.textContent = e.message; save.disabled = false; }
        });
        const row = el('div', 'mk-actions'); row.append(save, draft, btn('Cancel', 'btn btn-outline', () => dlg.remove()));
        if (it) row.appendChild(btn('Delete', 'btn btn-outline', async () => { if (!confirm('Delete this planned post?')) return; try { await api('/api/content-plan?id=' + encodeURIComponent(it.id), 'DELETE'); dlg.remove(); await draw(); } catch (e: any) { msg.textContent = e.message; } }));
        dlg.append(el('h3', '', it ? 'Edit post' : 'Add post'), field('Title', title), field('Date', when), field('Channel', ch), field('Status', st), field('Owner', owner), field('Caption', cap), msg, row);
        body.prepend(dlg); title.focus();
    };
    await clientPicker(container, (id) => { clientId = id; void draw(); });
}

// ------------------------------------------------------------------ Campaign performance
async function performance(container: HTMLElement, hooks: MarketingHooks) {
    container.append(header('Campaign Performance', 'How coverage of the client moved during a campaign, against the equal period before it. This is earned coverage from the stored archive, not platform analytics such as reach or clicks.'));
    const out = el('div'); let camps: any[] = [];
    try { camps = (await api('/api/campaigns')).campaigns.filter((c: any) => c.clientId); } catch (e: any) { container.appendChild(note(e.message, 'text-error')); return; }
    if (!camps.length) { container.appendChild(note('No campaigns linked to a client yet. Create one in Campaign Builder with a client and a start date.')); return; }
    const sel = select(camps.map((c) => [c.id, `${c.name} (${c.clientName || 'client'})`] as [string, string]));
    const go = async () => {
        out.replaceChildren(note('Measuring...'));
        try {
            const r = await api('/api/campaign-performance?id=' + encodeURIComponent(sel.value));
            out.replaceChildren();
            const k = el('div', 'mk-kpis'); k.append(kpi('Mentions', String(r.mentions), `${r.before} in the period before`), kpi('Change', sign(r.delta.mentions), `${r.from} to ${r.to}`), kpi('Net sentiment', r.netSentiment === null ? 'n/a' : sign(r.netSentiment, ''), r.beforeNet === null ? 'no earlier reading' : sign(r.beforeNet, '') + ' before'), kpi('Planned posts', String(r.plan.total), (r.plan.byStatus.posted || 0) + ' marked posted'));
            out.append(k, el('h3', '', 'Mentions per day'), spark(r.byDay), el('h3', '', 'Sentiment'), mix(r.sentiment), el('h3', '', 'Outlets'), bars(r.topSources.map((s: any) => ({ name: s.source, n: s.n })), 'No outlets in this period.'));
            if (r.shareOfVoice.length > 1) out.append(el('h3', '', 'Share of voice'), bars(r.shareOfVoice.map((v: any) => ({ name: v.name, n: v.mentions, label: v.share === null ? '' : v.share + '%', highlight: v.isClient })), ''));
            if (r.truncated) out.appendChild(note('The period holds more stories than one request examines, so counts are a floor.', 'text-warning'));
            out.appendChild(btn('Export PDF', 'btn btn-primary', () => void hooks.pdf({ client: r.client.name, campaign: r.campaign.name, status: r.campaign.status, from: r.from, to: r.to, previous: r.previous, mentions: r.mentions, before: r.before, delta: r.delta, sentiment: r.sentiment, netSentiment: r.netSentiment, beforeNet: r.beforeNet, byDay: r.byDay, topSources: r.topSources, shareOfVoice: r.shareOfVoice, latest: r.latest, truncated: r.truncated, plan: r.plan })));
        } catch (e: any) { out.replaceChildren(note(e.message, 'text-error')); }
    };
    sel.addEventListener('change', () => void go());
    container.append(field('Campaign', sel), out); await go();
}

// ------------------------------------------------------------------ Competitor tracking
async function competitors(container: HTMLElement) {
    container.append(header('Competitor Tracking', 'Your client against the rivals on its watchlist, from stored coverage: who gets talked about, how, and where. Rivals are set in the client watchlist (up to five).'));
    const out = el('div'); let clientId = '', days = 30;
    const range = select([['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']], '30');
    const go = async () => {
        out.replaceChildren(note('Loading...'));
        try {
            const r = await api(`/api/competitors?clientId=${encodeURIComponent(clientId)}&days=${days}`);
            out.replaceChildren();
            if (!r.hasRivals) { out.appendChild(note('No rivals on this client\'s watchlist yet. Add up to five competitors in the client settings to compare.')); return; }
            out.append(el('h3', '', 'Share of voice'), bars([{ name: 'This client', n: r.client.mentions, label: `${r.client.mentions} (${r.client.share ?? 0}%)`, highlight: true }, ...r.rivals.map((v: any) => ({ name: v.name, n: v.mentions, label: `${v.mentions} (${v.share ?? 0}%)` }))], ''));
            if (r.outpacing.length) out.appendChild(note('Getting more coverage than your client: ' + r.outpacing.join(', ') + '.', 'text-warning'));
            const cards = el('div', 'mk-cards');
            for (const v of [{ name: 'This client', ...r.client, headlines: [] as any[] }, ...r.rivals]) {
                const c = el('div', 'mk-card'); c.append(el('h4', '', v.name), el('p', 'text-secondary', `${v.mentions} mentions, net sentiment ${v.netSentiment === null ? 'n/a' : sign(v.netSentiment, '')}`), mix(v.sentiment), el('p', 'text-secondary', v.topSources.length ? 'Top outlets: ' + v.topSources.map((s: any) => s.source + ' (' + s.n + ')').join(', ') : 'No outlets yet.'));
                for (const h of v.headlines) { const a = el('a', 'mk-headline', h.title); a.href = /^https?:/.test(h.url || '') ? h.url : '#'; a.target = '_blank'; a.rel = 'noopener noreferrer'; c.appendChild(a); }
                cards.appendChild(c);
            }
            out.append(cards);
            if (r.truncated) out.appendChild(note('The period holds more stories than one request examines, so counts are a floor.', 'text-warning'));
        } catch (e: any) { out.replaceChildren(note(e.message, 'text-error')); }
    };
    range.addEventListener('change', () => { days = parseInt(range.value, 10); void go(); });
    container.append(field('Period', range), out);
    await clientPicker(container, (id) => { clientId = id; void go(); });
    container.insertBefore(container.querySelector('.mk-picker')!, out);
}

// ------------------------------------------------------------------ Audience and content ideas
async function ideas(container: HTMLElement) {
    container.append(header('Audience & Content Ideas', 'A brief grounded in your client\'s real coverage: who to speak to, what to say, and what to post. Audiences and ideas are AI estimates. Check them before acting.'));
    const out = el('div'); let clientId = '';
    const focus = input('text', '', 300); focus.placeholder = 'Optional focus, for example the Raya campaign or first-time borrowers';
    const run = btn('Write the brief', 'btn btn-primary', async () => {
        run.disabled = true; out.replaceChildren(note('Reading the coverage and writing the brief...'));
        try {
            const r = await api('/api/marketing-brief', 'POST', { clientId, days: 30, focus: focus.value });
            const b = r.brief; out.replaceChildren();
            out.append(el('span', 'au-chip au-chip--neu', 'AI estimate'), note(`Based on ${r.basedOn.mentions} mentions in the last ${r.days} days.`), el('p', '', b.summary));
            const list = (title: string, items: string[]) => { if (!items.length) return; const ul = el('ul'); for (const t of items) ul.appendChild(el('li', '', t)); out.append(el('h3', '', title), ul); };
            if (b.audiences.length) { out.appendChild(el('h3', '', 'Audiences')); const cards = el('div', 'mk-cards'); for (const a of b.audiences) { const c = el('div', 'mk-card'); c.append(el('h4', '', a.name), el('p', '', a.why), el('p', 'text-secondary', `Channels: ${a.channels.map((x: string) => CH_LABEL[x]).join(', ') || 'not stated'}. Confidence: ${a.confidence}.`)); cards.appendChild(c); } out.appendChild(cards); }
            list('Messages', b.messages); list('Hooks', b.hooks);
            if (b.contentIdeas.length) {
                out.appendChild(el('h3', '', 'Content ideas')); const cards = el('div', 'mk-cards');
                for (const i of b.contentIdeas) {
                    const c = el('div', 'mk-card'); c.append(el('h4', '', i.title), el('p', 'text-secondary', `${CH_LABEL[i.channel]}${i.format ? ', ' + i.format : ''}`), el('p', '', i.angle), el('p', 'text-secondary', i.basedOn ? 'Based on: ' + i.basedOn : ''));
                    const add = btn('Add to calendar', 'btn btn-outline', async () => { add.disabled = true; try { await api('/api/content-plan', 'POST', { title: i.title, plannedOn: ymd(new Date(Date.now() + 7 * 864e5)), channel: i.channel, status: 'idea', notes: i.angle, clientId }); add.textContent = 'Added as an idea next week'; } catch (e: any) { add.textContent = e.message; add.disabled = false; } });
                    c.appendChild(add); cards.appendChild(c);
                }
                out.appendChild(cards);
            }
            list('Risks to watch', b.risks); list('Avoid', b.avoid); list('Next steps', b.nextSteps);
        } catch (e: any) { out.replaceChildren(note(e.message, 'text-error')); }
        run.disabled = false;
    });
    container.append(field('Focus', focus), run, out);
    await clientPicker(container, (id) => { clientId = id; out.replaceChildren(); });
    container.insertBefore(container.querySelector('.mk-picker')!, container.querySelector('.form-control'));
}

export async function renderMarketingView(container: HTMLElement, tab: MarketingTab, hooks: MarketingHooks): Promise<void> {
    container.replaceChildren(); container.classList.add('mk');
    if (tab === 'calendar') return calendar(container);
    if (tab === 'performance') return performance(container, hooks);
    if (tab === 'competitors') return competitors(container);
    return ideas(container);
}
