// Marketing screen (board 3 of the design): campaign cards, search/filter, CSV download,
// and the owner-only client-report-link list. Data comes from the same Pages Functions the
// old screen uses: GET /api/campaigns[?q=&status=&clientId=], GET /api/campaigns?format=csv,
// GET/POST/DELETE /api/campaign-report-shares. This component only renders and calls the
// `api` prop; the host in index.tsx supplies the app's CSRF-safe fetch and toast/confirm.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
    CAMPAIGN_FILTER_STATUSES, campaignStatusLabel, formatBudget, formatCount, campaignRates, formatRate,
    validateCampaign, campaignToDraft, campaignBody, type CampaignDraft,
} from '../../marketing-campaigns';

export interface Campaign {
    id: string; name: string; description?: string | null; status: string;
    clientId?: string | null; clientName?: string | null;
    goal?: string | null; channels?: string | null; budgetSen?: number | null;
    impressions?: number | null; clicks?: number | null; conversions?: number | null;
    startsOn?: string | null; endsOn?: string | null;
    openTasks?: number; pendingApprovals?: number;
}
export interface ReportShare {
    id: string; campaign: string; title: string; live: boolean; canCopy: boolean; url: string | null;
    views: number; lastViewedAt: number | null; createdAt: number; expiresAt: number; revokedAt: number | null;
}
export interface ClientOption { id: string; name: string }
export interface MarketingApi {
    get: (url: string) => Promise<any>;
    call: (url: string, method: string, payload?: any) => Promise<any>;
    downloadCsv: (url: string) => Promise<void>;
}
export interface MarketingProps {
    api: MarketingApi;
    role: string | null;
    clients: ClientOption[];
    currentClientId: string | null;
    notify: (message: string, kind?: 'success' | 'error') => void;
    confirm: (message: string, onConfirm: () => void) => void;
    onShowTasks: (campaignId: string) => void;
}

const day = (s: string | null | undefined) => (s ? new Date(s + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
const daySec = (s: number | null | undefined) => (s ? new Date(s * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const errText = (e: any, fallback: string) => String(e?.message || fallback);

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
    active: { label: 'LIVE', cls: 'bg-success/15 text-success' },
    planning: { label: 'DRAFT', cls: 'bg-warning/20 text-warning' },
    closed: { label: 'DONE', cls: 'bg-base-content/10 text-base-content/60' },
};

function StateBox({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
    return (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-(--border-color) px-6 py-12 text-center">
            <h3 className="text-lg font-semibold text-(--text-primary)">{title}</h3>
            <p className="max-w-md text-sm text-(--text-secondary)">{body}</p>
            {action}
        </div>
    );
}

const inputCls = 'input input-bordered w-full focus:outline-none';
const labelCls = 'mb-1 block text-sm font-medium text-(--text-primary)';

export function Marketing({ api, role, clients, currentClientId, notify, confirm, onShowTasks }: MarketingProps) {
    const isOwner = role === 'owner';
    const readOnly = role === 'viewer';
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState<string | null>(null);
    const [campaigns, setCampaigns] = useState<Campaign[]>([]);
    const [q, setQ] = useState('');
    const [status, setStatus] = useState('');
    const [clientId, setClientId] = useState('');
    const [links, setLinks] = useState<ReportShare[]>([]);
    const [linksLoading, setLinksLoading] = useState(isOwner);
    const [linksError, setLinksError] = useState<string | null>(null);
    const [draft, setDraft] = useState<CampaignDraft | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [formError, setFormError] = useState<string | null>(null);
    const [fieldError, setFieldError] = useState<string>('');
    const [saving, setSaving] = useState(false);
    const [busyLink, setBusyLink] = useState<string | null>(null);
    const [viewId, setViewId] = useState<string | null>(null);
    const [notesId, setNotesId] = useState<string | null>(null);
    const [notes, setNotes] = useState<{ body: string; authorName?: string; createdAt?: number }[] | null>(null);
    const [notesError, setNotesError] = useState<string | null>(null);
    const seq = useRef(0);

    const qs = useCallback(() => {
        const p = new URLSearchParams();
        if (q.trim()) p.set('q', q.trim());
        if (status) p.set('status', status);
        if (clientId) p.set('clientId', clientId);
        const s = p.toString();
        return s ? '?' + s : '';
    }, [q, status, clientId]);

    const loadLinks = useCallback(async () => {
        if (!isOwner) return;
        setLinksLoading(true); setLinksError(null);
        try {
            const o = await api.get('/api/campaign-report-shares');
            setLinks(o.shares || []);
        } catch (e: any) { setLinksError(errText(e, 'Could not load client report links.')); }
        finally { setLinksLoading(false); }
    }, [api, isOwner]);

    const load = useCallback(async () => {
        const mine = ++seq.current;
        setLoading(true); setFailed(null);
        try {
            const o = await api.get('/api/campaigns' + qs());
            if (mine !== seq.current) return;
            setCampaigns(o.campaigns || []);
        } catch (e: any) {
            if (mine === seq.current) setFailed(errText(e, 'Could not load campaigns.'));
        } finally { if (mine === seq.current) setLoading(false); }
    }, [api, qs]);

    useEffect(() => { const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load]);
    useEffect(() => { void loadLinks(); }, [loadLinks]);

    const filtered = q.trim() || status || clientId;
    const clearFilters = () => { setQ(''); setStatus(''); setClientId(''); };

    const downloadCsv = async () => {
        try { await api.downloadCsv('/api/campaigns?format=csv' + qs()); notify('CSV downloaded.'); }
        catch (e: any) { notify(errText(e, 'Could not download the CSV.'), 'error'); }
    };

    const openNew = () => {
        setEditingId(null); setFormError(null); setFieldError('');
        setDraft({ name: '', description: '', goal: '', channels: '', clientId: currentClientId || '', status: 'planning', startsOn: '', endsOn: '', budgetRinggit: '', impressions: '', clicks: '', conversions: '' });
    };
    const openEdit = (c: Campaign) => { setEditingId(c.id); setFormError(null); setFieldError(''); setDraft(campaignToDraft(c)); };

    const save = async (e: FormEvent) => {
        e.preventDefault();
        if (!draft) return;
        const problem = validateCampaign(draft);
        if (problem) { setFieldError(problem.field); setFormError(problem.message); return; }
        setSaving(true); setFormError(null);
        try {
            if (editingId) await api.call(`/api/campaigns?id=${encodeURIComponent(editingId)}`, 'PATCH', campaignBody(draft));
            else await api.call('/api/campaigns', 'POST', campaignBody(draft));
            notify(editingId ? 'Campaign updated.' : 'Campaign created.');
            setDraft(null);
            await load();
        } catch (err: any) { setFormError(errText(err, 'Could not save the campaign.')); }
        finally { setSaving(false); }
    };

    const setCampaignStatus = async (c: Campaign, next: string) => {
        try { await api.call(`/api/campaigns?id=${encodeURIComponent(c.id)}`, 'PATCH', { status: next }); notify('Campaign status updated.'); await load(); }
        catch (err: any) { notify(errText(err, 'Could not update the campaign.'), 'error'); }
    };

    const removeCampaign = (c: Campaign) => confirm('Delete this campaign with its tasks, notes and approvals? This cannot be undone.', async () => {
        try { await api.call(`/api/campaigns?id=${encodeURIComponent(c.id)}`, 'DELETE'); notify('Campaign deleted.'); await load(); await loadLinks(); }
        catch (err: any) { notify(errText(err, 'Could not delete the campaign.'), 'error'); }
    });

    const makeReport = async (c: Campaign) => {
        setBusyLink(c.id);
        try {
            const out = await api.call('/api/campaign-report-shares', 'POST', { campaignId: c.id });
            if (!out.url) throw new Error('The server did not return a link.');
            try { await navigator.clipboard.writeText(out.url); notify('Report link copied. It opens a read-only page for your client.'); }
            catch { notify('Report link: ' + out.url); }
            window.open(out.url, '_blank', 'noopener');
            await loadLinks();
        } catch (err: any) { notify(errText(err, 'Could not make the report link.'), 'error'); }
        finally { setBusyLink(null); }
    };

    const copyLink = async (s: ReportShare) => {
        if (!s.url) return;
        try { await navigator.clipboard.writeText(s.url); notify('Report link copied.'); }
        catch { notify('Report link: ' + s.url); }
    };

    const revoke = (s: ReportShare) => confirm('Revoke this link? Anyone who has it will no longer be able to open the report.', async () => {
        setBusyLink(s.id);
        try { await api.call(`/api/campaign-report-shares?id=${encodeURIComponent(s.id)}`, 'DELETE'); notify('Link revoked.'); await loadLinks(); }
        catch (err: any) { notify(errText(err, 'Could not revoke the link.'), 'error'); }
        finally { setBusyLink(null); }
    });

    const toggleNotes = async (c: Campaign) => {
        if (notesId === c.id) { setNotesId(null); setNotes(null); setNotesError(null); return; }
        setNotesId(c.id); setNotes(null); setNotesError(null);
        try {
            const d = await api.get(`/api/notes?type=campaign&id=${encodeURIComponent(c.id)}`);
            setNotes(d.notes || []);
        } catch (err: any) { setNotesError(errText(err, 'Could not load notes.')); }
    };

    const field = (label: string, key: keyof CampaignDraft, opts: { type?: string; hint?: string; ph?: string; max?: number } = {}) => (
        <div>
            <label className={labelCls} htmlFor={`mk-${key}`}>{label}</label>
            <input id={`mk-${key}`} className={inputCls} type={opts.type || 'text'} maxLength={opts.max} placeholder={opts.ph}
                value={draft?.[key] ?? ''} aria-invalid={fieldError === key || undefined}
                onChange={(e) => draft && setDraft({ ...draft, [key]: e.target.value })} />
            {opts.hint && <p className="mt-1 text-sm text-(--text-secondary)">{opts.hint}</p>}
            {fieldError === key && formError && <p className="mt-1 text-sm text-error" role="alert">{formError}</p>}
        </div>
    );

    return (
        <div className="mx-auto w-full max-w-6xl px-1 py-2 sm:px-2">
            <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
                <div>
                    <h2 className="text-3xl font-bold tracking-tight text-(--text-primary)">Marketing</h2>
                    <p className="mt-1 max-w-2xl text-sm text-(--text-secondary)">
                        Agency campaigns for your clients: the goal, the channels, the budget and dates, and the delivery numbers.
                        Tasks and approvals for the same campaigns are in Campaigns &amp; Tasks.
                    </p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-outline" onClick={() => void downloadCsv()}>Download CSV</button>
                    {!readOnly && <button type="button" className="btn btn-primary" onClick={openNew}>New campaign</button>}
                </div>
            </div>

            {readOnly && <p className="mb-4 text-sm text-(--text-secondary)" role="note">Your role is read-only. You can read campaigns here, but you cannot create or change them. Ask an organisation owner if you need to make changes.</p>}

            <div className="mb-6 grid gap-3 sm:grid-cols-[1fr_12rem_12rem]">
                <div>
                    <label className={labelCls} htmlFor="mk-q">Search campaigns</label>
                    <input id="mk-q" className={inputCls} type="search" maxLength={120} placeholder="Search by name, client or description" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                <div>
                    <label className={labelCls} htmlFor="mk-status-filter">Status</label>
                    <select id="mk-status-filter" className="select select-bordered w-full" value={status} onChange={(e) => setStatus(e.target.value)}>
                        {CAMPAIGN_FILTER_STATUSES.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                </div>
                <div>
                    <label className={labelCls} htmlFor="mk-client-filter">Client</label>
                    <select id="mk-client-filter" className="select select-bordered w-full" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                        <option value="">All clients</option>
                        {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                </div>
            </div>

            {loading && (
                <div className="rounded-xl border border-(--border-color) bg-(--surface) p-10 text-center" role="status" aria-live="polite">
                    <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-(--border-color) border-t-(--app-accent)" aria-hidden="true" />
                    <p className="text-sm text-(--text-secondary)">Loading campaigns…</p>
                </div>
            )}

            {!loading && failed && (
                <StateBox title="We could not load your campaigns" body={`${failed} Your other work is safe. Check your connection, then try again.`}
                    action={<button type="button" className="btn btn-primary" onClick={() => void load()}>Try again</button>} />
            )}

            {!loading && !failed && campaigns.length === 0 && (filtered ? (
                <StateBox title="No campaigns match" body="No campaign matches your search and filters. Clear the search or choose a different status, then look again."
                    action={<button type="button" className="btn btn-primary" onClick={clearFilters}>Clear search and filters</button>} />
            ) : (
                <StateBox title="No campaigns yet" body="Start your first campaign: give it a name, a client, a goal and dates, then run its tasks in Campaigns & Tasks."
                    action={!readOnly ? <button type="button" className="btn btn-primary" onClick={openNew}>New campaign</button> : undefined} />
            ))}

            {!loading && !failed && campaigns.length > 0 && (
                <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                    {campaigns.map((c) => {
                        const r = campaignRates(c);
                        const badge = STATUS_BADGE[c.status] || STATUS_BADGE.planning;
                        const dates = [c.startsOn ? day(c.startsOn) : '', c.endsOn ? day(c.endsOn) : ''].filter(Boolean).join(' – ');
                        const meta = [c.clientName || '', formatBudget(c.budgetSen), dates].filter(Boolean).join(' · ');
                        const stats: [string, string][] = [
                            [formatCount(c.impressions) ? formatCount(c.impressions) : '—', 'Reached'],
                            [formatRate(r.ctr) || '—', 'Click rate'],
                            [formatCount(c.conversions) ? formatCount(c.conversions) : '—', 'Conversions'],
                        ];
                        const open = viewId === c.id;
                        return (
                            <article key={c.id} className="flex flex-col gap-3 rounded-xl border border-(--border-color) bg-(--surface) p-5 shadow-sm">
                                <div className="flex items-start justify-between gap-3">
                                    <h3 className="text-lg font-semibold text-(--text-primary)">{c.name}</h3>
                                    <span className={`flex-none rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide ${badge.cls}`}>{badge.label}</span>
                                </div>
                                <p className="text-sm text-(--text-secondary)">{meta || 'No details yet.'}</p>
                                {c.channels && <p className="text-sm text-(--text-secondary)">Channels: {c.channels}</p>}
                                <div className="flex gap-6">
                                    {stats.map(([v, l]) => (
                                        <div key={l}><div className="text-lg font-semibold text-(--text-primary)">{v}</div><div className="text-xs tracking-wide text-(--text-secondary) uppercase">{l}</div></div>
                                    ))}
                                </div>
                                <p className="text-sm text-(--text-secondary)">Open tasks: {c.openTasks ?? 0} · Approvals waiting: {c.pendingApprovals ?? 0}</p>

                                {open && (
                                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-(--border-color) pt-3 text-sm">
                                        {([
                                            ['Status', campaignStatusLabel(c.status)], ['Client', c.clientName || 'No client'],
                                            ['Goal', c.goal || 'Not set'], ['Channels', c.channels || 'Not set'],
                                            ['Budget', formatBudget(c.budgetSen) || 'Not set'], ['Dates', dates || 'No dates'],
                                            ['People reached', formatCount(c.impressions) || 'Not recorded'], ['Clicks', formatCount(c.clicks) || 'Not recorded'],
                                            ['Click rate', formatRate(r.ctr) || 'Not recorded'], ['Conversions', formatCount(c.conversions) || 'Not recorded'],
                                            ['Conversion rate', formatRate(r.conv) || 'Not recorded'],
                                        ] as [string, string][]).map(([k, v]) => (
                                            <div key={k}><dt className="text-(--text-secondary)">{k}</dt><dd className="font-medium text-(--text-primary)">{v}</dd></div>
                                        ))}
                                        {c.description && <p className="col-span-2 text-(--text-secondary)">{c.description}</p>}
                                    </dl>
                                )}

                                {notesId === c.id && (
                                    <div className="border-t border-(--border-color) pt-3 text-sm" aria-live="polite">
                                        {notesError ? <p className="text-error" role="alert">{notesError} <button type="button" className="btn btn-outline btn-xs ml-2" onClick={() => void toggleNotes(c)}>Try again</button></p>
                                            : notes === null ? <p className="text-(--text-secondary)">Loading notes…</p>
                                            : notes.length ? notes.map((n, i) => (
                                                <div key={i} className="border-b border-(--border-color) py-2 last:border-0">
                                                    <span className="whitespace-pre-wrap text-(--text-primary)">{n.body}</span>{' '}
                                                    <span className="text-(--text-secondary)">· {n.authorName || ''}, {daySec(n.createdAt)}</span>
                                                </div>))
                                            : <p className="text-(--text-secondary)">No notes yet. Notes on this campaign will appear here when someone adds one.</p>}
                                    </div>
                                )}

                                {!readOnly && (
                                    <div>
                                        <label className={labelCls} htmlFor={`mk-status-${c.id}`}>Status of {c.name}</label>
                                        <select id={`mk-status-${c.id}`} className="select select-bordered w-full" value={c.status} onChange={(e) => void setCampaignStatus(c, e.target.value)}>
                                            <option value="planning">Planning</option><option value="active">Active</option><option value="closed">Closed</option>
                                        </select>
                                    </div>
                                )}

                                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                                    <button type="button" className="btn btn-outline btn-sm" aria-expanded={open} onClick={() => setViewId(open ? null : c.id)}>{open ? 'Hide details' : 'View'}</button>
                                    {isOwner && <button type="button" className="btn btn-outline btn-sm" disabled={busyLink === c.id} onClick={() => void makeReport(c)}>{busyLink === c.id ? 'Making link…' : 'Client report'}</button>}
                                    {!readOnly && <button type="button" className="btn btn-outline btn-sm" onClick={() => openEdit(c)}>Edit</button>}
                                    <button type="button" className="btn btn-outline btn-sm" onClick={() => onShowTasks(c.id)}>Show tasks</button>
                                    <button type="button" className="btn btn-ghost btn-sm" aria-expanded={notesId === c.id} onClick={() => void toggleNotes(c)}>Notes</button>
                                    {!readOnly && <button type="button" className="btn btn-ghost btn-sm text-error" onClick={() => removeCampaign(c)}>Delete</button>}
                                </div>
                            </article>
                        );
                    })}
                </div>
            )}

            {draft && (
                <form className="mt-8 rounded-xl border border-(--border-color) bg-(--surface) p-5 shadow-sm" onSubmit={save} noValidate>
                    <h3 className="mb-4 text-lg font-semibold text-(--text-primary)">{editingId ? 'Edit campaign' : 'New campaign'}</h3>
                    {formError && fieldError === '' && <p className="mb-4 text-sm text-error" role="alert">{formError}</p>}
                    <div className="grid gap-4 sm:grid-cols-2">
                        {field('Campaign name', 'name', { ph: 'Hari Raya 2027', max: 120 })}
                        <div>
                            <label className={labelCls} htmlFor="mk-clientId">Client</label>
                            <select id="mk-clientId" className="select select-bordered w-full" value={draft.clientId} onChange={(e) => setDraft({ ...draft, clientId: e.target.value })}>
                                <option value="">No client</option>
                                {clients.map((cl) => <option key={cl.id} value={cl.id}>{cl.name}</option>)}
                            </select>
                        </div>
                        {field('Goal', 'goal', { ph: 'Raise savings sign-ups', max: 500 })}
                        {field('Channels', 'channels', { ph: 'Social, radio, email', max: 300 })}
                        {field('Budget (RM)', 'budgetRinggit', { hint: 'Enter the amount in ringgit, for example 5000. Leave empty if there is no budget.' })}
                        {field('People reached', 'impressions', { hint: 'How many people saw this campaign. Leave empty if not recorded yet.' })}
                        {field('Clicks', 'clicks', { hint: 'How many people clicked. Leave empty if not recorded yet.' })}
                        {field('Conversions', 'conversions', { hint: 'How many people took the wanted action. Leave empty if not recorded yet.' })}
                        {field('Starts', 'startsOn', { type: 'date' })}
                        {field('Ends', 'endsOn', { type: 'date' })}
                        <div>
                            <label className={labelCls} htmlFor="mk-status">Status</label>
                            <select id="mk-status" className="select select-bordered w-full" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })}>
                                <option value="planning">Planning</option><option value="active">Active</option><option value="closed">Closed</option>
                            </select>
                        </div>
                        <div className="sm:col-span-2">
                            <label className={labelCls} htmlFor="mk-description">Description</label>
                            <textarea id="mk-description" className="textarea textarea-bordered w-full" rows={3} maxLength={4000} value={draft.description}
                                onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
                        </div>
                    </div>
                    <div className="mt-4 flex gap-2">
                        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Create campaign'}</button>
                        <button type="button" className="btn btn-outline" onClick={() => setDraft(null)}>Cancel</button>
                    </div>
                </form>
            )}

            {isOwner && (
                <section className="mt-8 rounded-xl border border-(--border-color) bg-(--surface) p-5 shadow-sm" aria-labelledby="mk-links-h">
                    <div className="mb-1 flex items-center justify-between gap-3">
                        <h3 id="mk-links-h" className="text-lg font-semibold text-(--text-primary)">Client report links</h3>
                        <span className="text-xs tracking-wide text-(--text-secondary) uppercase">Owners only</span>
                    </div>
                    <p className="mb-4 text-sm text-(--text-secondary)">Links you made for these campaigns. A client sees a read-only copy of the campaign when the link was made. Revoke a link and it stops at once.</p>
                    {linksLoading && <p className="text-sm text-(--text-secondary)" role="status">Loading client report links…</p>}
                    {!linksLoading && linksError && (
                        <p className="text-sm text-error" role="alert">{linksError} <button type="button" className="btn btn-outline btn-xs ml-2" onClick={() => void loadLinks()}>Try again</button></p>
                    )}
                    {!linksLoading && !linksError && links.length === 0 && (
                        <p className="text-sm text-(--text-secondary)">No client report links yet. Choose “Client report” on a campaign to make one.</p>
                    )}
                    {!linksLoading && !linksError && links.length > 0 && (
                        <ul className="divide-y divide-(--border-color)">
                            {links.map((s) => {
                                const state = s.revokedAt ? 'Revoked' : s.live ? 'Live' : 'Expired';
                                const seen = s.views ? ` · opened ${s.views} time${s.views === 1 ? '' : 's'}${s.lastViewedAt ? ', last ' + daySec(s.lastViewedAt) : ''}` : '';
                                const until = !s.revokedAt && s.expiresAt ? ` · Live until ${daySec(s.expiresAt)}` : '';
                                return (
                                    <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                                        <div className="min-w-0 flex-1">
                                            <div className="font-medium text-(--text-primary)">{[s.campaign || s.title || 'Campaign report', s.title && s.campaign ? s.title : ''].filter(Boolean).join(' · ')}</div>
                                            <div className="text-sm text-(--text-secondary)">{state}{until} · made {daySec(s.createdAt)}{seen}</div>
                                            {s.live && !s.canCopy && <div className="text-sm text-(--text-secondary)">This link was made before copies were saved, so it cannot be copied again. Open the original message to reuse it.</div>}
                                        </div>
                                        {s.live && s.canCopy && s.url && (
                                            <>
                                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyLink(s)}>Copy</button>
                                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.open(s.url!, '_blank', 'noopener')}>Open</button>
                                            </>
                                        )}
                                        {s.live && <button type="button" className="btn btn-ghost btn-sm text-error" disabled={busyLink === s.id} onClick={() => revoke(s)}>{busyLink === s.id ? 'Revoking…' : 'Revoke'}</button>}
                                        {!s.live && <span className="text-xs font-semibold tracking-wide text-(--text-secondary) uppercase">{state}</span>}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </section>
            )}
        </div>
    );
}
