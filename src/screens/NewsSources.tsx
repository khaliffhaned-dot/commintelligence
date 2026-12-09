// Workspace: News Sources, as a React screen. The RSS feeds the monitor reads: add, switch on or off, remove, and see each one's last pull.
// The screen only draws and collects input; the API calls, toasts and the confirmation dialog are passed in by the app (see renderFeedsView).
import { useState } from 'react';

export interface Feed { id: string; name: string; url: string; lang?: string | null; active: number | boolean; last_ts: number | null; last_ok?: number | boolean | null; last_items?: number | null; last_error?: string | null }
export interface FeedActions {
    add(input: { name: string; url: string; lang: string }): Promise<string | null>; // an error message, or null when it worked
    toggle(id: string, active: boolean): void;
    remove(id: string, name: string): void;
}

const when = (ts: number | null) => (ts ? new Date(ts * 1000).toLocaleString('en-MY', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never');
const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? u : '#');

function Health({ f }: { f: Feed }) {
    if (f.last_ts == null) return <span className="text-secondary">not pulled yet</span>;
    if (f.last_ok) return <><span className="badge badge-success">OK</span> <span className="text-secondary">{f.last_items ?? 0} items · {when(f.last_ts)}</span></>;
    const err = String(f.last_error || '');
    return <><span className="badge badge-error">Failed</span> <span className="text-secondary" title={err}>{(err || 'error').slice(0, 60)} · {when(f.last_ts)}</span></>;
}

export function NewsSources({ feeds, actions }: { feeds: Feed[]; actions: FeedActions }) {
    const [name, setName] = useState('');
    const [url, setUrl] = useState('');
    const [lang, setLang] = useState('en');
    const [msg, setMsg] = useState('');
    const failing = feeds.filter((f) => f.last_ts != null && !f.last_ok).length;

    const add = async () => {
        setMsg('');
        const n = name.trim(), u = url.trim();
        if (!n || !u) { setMsg('Give the source a name and an RSS URL.'); return; }
        const err = await actions.add({ name: n, url: u, lang });
        if (err) setMsg(err);
    };

    return (
        <>
            <div className="view-header"><div>
                <h2>Workspace: News Sources</h2>
                <p className="text-secondary">The RSS feeds the monitor reads. Add, disable or remove sources and see each one's last pull — no deploy needed. {feeds.length} source{feeds.length === 1 ? '' : 's'}{failing ? <>, <span className="error-message">{failing} failing</span></> : ''}.</p>
            </div></div>
            <div className="card" style={{ marginBottom: '1.5rem' }}>
                <div className="card-body pb-0"><h3>Add a source</h3></div>
                <div className="card-body">
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(200px,100%),1fr))', gap: '0.75rem' }}>
                        <div className="form-control"><label htmlFor="feed-name">Name</label><input id="feed-name" className="input input-bordered w-full" maxLength={80} placeholder="e.g. The Star" value={name} onChange={(e) => setName(e.target.value)} /></div>
                        <div className="form-control"><label htmlFor="feed-url">RSS URL</label><input id="feed-url" className="input input-bordered w-full" type="url" maxLength={400} placeholder="https://…/feed" value={url} onChange={(e) => setUrl(e.target.value)} /></div>
                        <div className="form-control"><label htmlFor="feed-lang">Language</label>
                            <select id="feed-lang" className="select select-bordered w-full" value={lang} onChange={(e) => setLang(e.target.value)}>
                                <option value="en">English</option><option value="ms">Malay</option><option value="zh">Chinese</option><option value="ta">Tamil</option><option value="mixed">Mixed</option>
                            </select></div>
                    </div>
                    <button id="feed-add" type="button" className="btn btn-primary" onClick={add}>Add source</button> <span id="feed-msg" className="error-message" role="alert">{msg}</span>
                </div>
            </div>
            <div className="card"><div className="card-body pb-0"><h3>Sources ({feeds.length})</h3></div>
                <div className="card-body" style={{ overflowX: 'auto' }}>
                    <table className="table table-sm">
                        <thead><tr><th>Source</th><th>Lang</th><th>Last pull</th><th>Active</th><th></th></tr></thead>
                        <tbody>
                            {feeds.length ? feeds.map((f) => (
                                <tr key={f.id}>
                                    <td><strong>{f.name}</strong><div className="text-secondary"><a href={safeHref(f.url)} target="_blank" rel="noopener noreferrer">{f.url}</a></div></td>
                                    <td>{(f.lang || '—').toUpperCase()}</td>
                                    <td><Health f={f} /></td>
                                    <td><label className="switch-label"><input type="checkbox" checked={!!f.active} aria-label="Active" onChange={(e) => actions.toggle(f.id, e.target.checked)} /> {f.active ? 'On' : 'Off'}</label></td>
                                    <td><button type="button" className="btn btn-outline" onClick={() => actions.remove(f.id, f.name)}>Remove</button></td>
                                </tr>
                            )) : <tr><td colSpan={5} className="text-secondary">No sources yet. Add one above.</td></tr>}
                        </tbody>
                    </table>
                </div>
            </div>
        </>
    );
}
