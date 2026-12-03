// Dashboard > Ask PRVAiL, as a React screen: questions answered from the organisation's own data, with numbered sources.
// The screen keeps the conversation and the form; the question itself is sent by the app (the `ask` prop), and the conversation is
// kept by the app too (`log`, `onLog`) so it survives moving to another screen and back.
import { Fragment, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';

export interface Source { n: number; url: string; title: string; source?: string; date?: string }
export interface Message { role: 'user' | 'assistant'; content: string; sources?: Source[]; error?: boolean }
export interface Answer { answer: string; sources?: Source[] }

const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? u : '#');

/** The answer text with **bold**, numbered citations that match a source, and line breaks. Nothing else is interpreted. */
export function AnswerText({ text, sources = [], onCite }: { text: string; sources?: Source[]; onCite: (s: Source) => void }) {
    const byN = new Map(sources.map((s) => [s.n, s]));
    const lines = text.split('\n');
    return <>{lines.map((line, li) => (
        <Fragment key={li}>
            {li > 0 && <br />}
            {line.split(/(\*\*[^*]+\*\*|\[\d{1,3}\])/).map((part, i): ReactNode => {
                const bold = /^\*\*([^*]+)\*\*$/.exec(part);
                if (bold) return <strong key={i}>{bold[1]}</strong>;
                const cite = /^\[(\d{1,3})\]$/.exec(part);
                const s = cite ? byN.get(Number(cite[1])) : undefined;
                if (cite && s) return <a key={i} className="as-cite" href={safeHref(s.url)} target="_blank" rel="noopener noreferrer" title={`${s.source || ''}: ${s.title}`} onClick={(e) => { e.preventDefault(); onCite(s); }}>[{cite[1]}]</a>;
                return part;
            })}
        </Fragment>
    ))}</>;
}

export function Assistant({ clientName, badgeHtml, log: initial, onLog, ask }: {
    clientName: string; badgeHtml: string; log: Message[]; onLog: (next: Message[]) => void; ask: (q: string, history: { role: string; content: string }[]) => Promise<Answer>;
}) {
    const [log, setLog] = useState<Message[]>(initial);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const [pop, setPop] = useState<Source | null>(null);
    const logRef = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLTextAreaElement>(null);
    const openRef = useRef<HTMLAnchorElement>(null);
    const suggestions = clientName
        ? [`What has the coverage of ${clientName} been like this week?`, `Which outlets covered ${clientName} most this month?`, 'Which pitch follow-ups are due?', 'What is waiting on me?']
        : ['What are the main stories this week?', 'Which pitch follow-ups are due?', 'Who on my media list covers banking?', 'What is waiting on me?'];

    const save = (next: Message[]) => { setLog(next); onLog(next); };
    useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [log, busy]);
    useEffect(() => { if (!pop) return; openRef.current?.focus(); const k = (e: KeyboardEvent | any) => { if (e.key === 'Escape') setPop(null); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [pop]);

    const send = async (raw: string) => {
        const q = raw.trim(); if (!q || busy) return;
        const history = log.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content }));
        let next: Message[] = [...log, { role: 'user', content: q }];
        save(next); setText(''); setBusy(true);
        try {
            const r = await ask(q, history);
            next = [...next, { role: 'assistant', content: r.answer, sources: r.sources || [] }];
        } catch (e: any) {
            next = [...next, { role: 'assistant', content: e?.message || 'Could not get an answer. Try again.', error: true }];
        }
        save(next); setBusy(false); input.current?.focus();
    };
    const onSubmit = (e: FormEvent) => { e.preventDefault(); void send(text); };
    const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); } };

    return (
        <>
            <div className="view-header">
                <div>
                    <h2>Ask PRVAiL <span dangerouslySetInnerHTML={{ __html: badgeHtml }} /></h2>
                    <p className="text-secondary">Ask about your coverage, clients, pitches, media list and tasks, in English, Bahasa Melayu, 中文 or தமிழ். Answers come only from your organisation's data, and every story is numbered to its source. Check the source before you act.</p>
                </div>
                <button type="button" className="btn btn-outline" id="as-clear" disabled={!log.length} onClick={() => { save([]); setPop(null); }}>Clear conversation</button>
            </div>
            <div className="card"><div className="card-body">
                {clientName && <p style={{ margin: '0 0 .75rem' }}><span className="client-chip" title="Questions are about this client unless you say otherwise">Client: {clientName}</span></p>}
                <div id="as-log" ref={logRef} className="as-log" role="log" aria-live="polite" aria-label="Conversation">
                    {log.map((m, i) => m.role === 'user'
                        ? <div key={i} className="as-msg as-msg--user"><span className="sr-only">You asked: </span>{m.content.split('\n').map((l, j) => <Fragment key={j}>{j > 0 && <br />}{l}</Fragment>)}</div>
                        : <div key={i} className={'as-msg as-msg--bot' + (m.error ? ' as-msg--error' : '')}>
                            <span className="sr-only">PRVAiL answered: </span>
                            {m.error ? m.content : <AnswerText text={m.content} sources={m.sources} onCite={setPop} />}
                            {m.sources && m.sources.length > 0 && (
                                <ol className="as-sources" aria-label="Sources">{m.sources.map((s) => (
                                    <li key={s.n} value={s.n}><a href={safeHref(s.url)} target="_blank" rel="noopener noreferrer">{s.title}</a> <span className="text-secondary">{s.source || ''}{s.date ? ', ' + s.date : ''}</span></li>
                                ))}</ol>
                            )}
                        </div>)}
                    {busy && <div className="as-msg as-msg--bot as-msg--pending"><div className="empty-state"><div className="spinner"></div><p>Reading your data…</p></div></div>}
                </div>
                <div id="as-suggest" className="examples" hidden={log.length > 0}>
                    <span className="text-secondary">Try:</span> {suggestions.map((s) => <Fragment key={s}><button type="button" className="as-chip" onClick={() => void send(s)}>{s}</button> </Fragment>)}
                </div>
                <form id="as-form" className="as-form" noValidate onSubmit={onSubmit}>
                    <label htmlFor="as-input" className="sr-only">Your question</label>
                    <textarea id="as-input" ref={input} className="textarea textarea-bordered w-full" rows={2} maxLength={2000} placeholder="e.g. Apa liputan tentang klien saya minggu ini?" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} />
                    <div className="as-form__row"><span className="text-secondary" style={{ fontSize: '.8rem' }}>Enter to send, Shift+Enter for a new line. It reads your data; it cannot send, change or delete anything.</span>
                        <button type="submit" className="btn btn-primary" id="as-send" disabled={busy}>Ask</button></div>
                </form>
            </div></div>
            {pop && (
                <div className="as-pop" role="dialog" aria-label={`Source [${pop.n}]`}>
                    <strong>{pop.title || 'Source'}</strong>
                    <p>{[pop.source, pop.date].filter(Boolean).join(', ')}</p>
                    <a ref={openRef} href={safeHref(pop.url)} target="_blank" rel="noopener noreferrer" className="btn btn-primary">Open the original</a>
                    <button type="button" className="btn btn-outline" onClick={() => setPop(null)}>Close</button>
                </div>
            )}
        </>
    );
}
