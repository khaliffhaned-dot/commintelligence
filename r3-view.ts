// Protect: 3R Watch. Coverage about Race, Religion and Royalty, newest and most heated first, with the clients each story names.
// Built with DOM calls, not markup strings. It is a keyword reading of headlines: a mention is not a finding, and it is not legal advice.
import { isNonEnglish, translateHeadline, explainR3 } from './ai-actions';
const api = async (url: string) => {
    const res = await fetch(url, { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { window.dispatchEvent(new CustomEvent('prvail-auth-required')); throw new Error('Your session has ended. Please sign in again.'); }
    if (!res.ok) throw new Error(data.error || 'Something went wrong (HTTP ' + res.status + ').');
    return data;
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const CATS: [string, string][] = [['', 'All three'], ['race', 'Race'], ['religion', 'Religion'], ['royalty', 'Royalty']];
const ago = (t: number) => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 60 ? m + ' min ago' : m < 2880 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

export async function renderR3View(container: HTMLElement): Promise<void> {
    container.replaceChildren();
    const head = el('div', 'view-header'); const hd = el('div');
    hd.append(el('h2', '', 'Protect: 3R Watch'), el('p', 'text-secondary', 'Coverage about Race, Religion and Royalty, the subjects most sensitive in Malaysia. Stories with heated wording (an insult, a police report, an arrest, a protest, a ban) are marked as issues and raise an alert when they name one of your clients. This is a keyword reading of headlines: a mention is not a finding, and it cannot tell whether anything unlawful was said. Read the story, and take legal advice before acting on a possible offence.'));
    head.appendChild(hd);
    const strip = el('div', 'r3-strip'); strip.setAttribute('role', 'status');
    const bar = el('div', 'cl-bar');
    const days = el('select', 'select select-bordered'); for (const [v, l] of [['1', 'Last 24 hours'], ['3', 'Last 3 days'], ['7', 'Last 7 days'], ['30', 'Last 30 days']]) { const o = el('option', '', l); o.value = v; days.appendChild(o); } days.value = '7';
    const cat = el('select', 'select select-bordered'); for (const [v, l] of CATS) { const o = el('option', '', l); o.value = v; cat.appendChild(o); }
    const level = el('select', 'select select-bordered'); for (const [v, l] of [['issues', 'Issues only (heated wording)'], ['all', 'Issues and mentions']]) { const o = el('option', '', l); o.value = v; level.appendChild(o); }
    bar.append(days, cat, level);
    const list = el('ul', 'dash-list r3-list');
    container.append(head, strip, bar, list);

    const load = async () => {
        list.replaceChildren(el('li', 'text-secondary', 'Loading…'));
        try {
            const d = await api(`/api/r3?days=${days.value}&scope=${level.value}${cat.value ? '&cat=' + cat.value : ''}`);
            const s = d.summary;
            strip.replaceChildren();
            const b = el('span', 'r3-count' + (s.issuesLast24h ? ' is-hot' : ''), s.issuesLast24h + ' issue' + (s.issuesLast24h === 1 ? '' : 's') + ' in the last 24 hours');
            strip.append(b, el('span', 'text-secondary', ` · in the period: ${s.issues} issues, ${s.mentions} mentions · race ${s.byCat.race}, religion ${s.byCat.religion}, royalty ${s.byCat.royalty}`));
            list.replaceChildren();
            if (!d.stories.length) { list.appendChild(el('li', 'text-secondary', level.value === 'issues' ? 'No stories with heated wording in this period. Choose "Issues and mentions" to see the rest.' : 'No stories about race, religion or royalty in this period.')); return; }
            for (const st of d.stories) {
                const li = el('li', 'dash-headline r3-item' + (st.heated ? ' is-issue' : ''));
                const a = el('a', '', decode(String(st.title))); a.href = /^https?:\/\//i.test(st.url || '') ? st.url : '#'; a.target = '_blank'; a.rel = 'noopener noreferrer';
                const meta = el('div', 'text-secondary'); meta.textContent = [st.source, ago(st.publishedAt)].filter(Boolean).join(' · ');
                const tags = el('div', 'r3-tags');
                for (const c of st.cats) tags.appendChild(el('span', 'r3-tag r3-tag--' + c, d.labels[c] || c));
                tags.appendChild(el('span', 'r3-tag ' + (st.heated ? 'r3-tag--issue' : ''), st.heated ? 'Issue: heated wording' : 'Mention'));
                for (const n of st.clients) tags.appendChild(el('span', 'client-chip', 'Names ' + n));
                li.append(a, meta, tags);
                const acts = el('div', 'ai-acts');
                const why = el('button', 'link-button', 'Why flagged?'); why.type = 'button';
                why.addEventListener('click', () => { void explainR3(why, acts, String(st.id)); });
                acts.appendChild(why);
                if (isNonEnglish(String(st.title))) {
                    const tr = el('button', 'link-button', 'Translate'); tr.type = 'button';
                    tr.addEventListener('click', () => { void translateHeadline(tr, acts, decode(String(st.title))); });
                    acts.appendChild(tr);
                }
                li.appendChild(acts); list.appendChild(li);
            }
        } catch (e: any) { list.replaceChildren(el('li', 'error-message', e.message)); }
    };
    for (const s of [days, cat, level]) s.addEventListener('change', () => { void load(); });
    await load();
}
