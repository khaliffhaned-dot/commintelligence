// Bridge between Morning Attention actions and the rest of the app.
// Attention buttons store a small payload and click the matching menu row so the existing
// screen code runs unchanged. Target screens can call consumeAttention() on open to read
// (and clear) any pending context.

const KEY = 'prvail-attention';

export type AttentionPayload = {
    hint: string;
    title?: string;
    meta?: Record<string, unknown>;
    at: number;
};

const VIEW: Record<string, string> = {
    holding: 'amplify-composer-view',
    pitch: 'outreach-pitches-view',
    approval: 'workspace-workflow-view',
    case: 'veritas-cases-view',
};

/** Store the payload and open the matching screen by clicking its menu row. */
export function goFromAttention(hint: string, meta?: Record<string, unknown>, title?: string): void {
    const payload: AttentionPayload = { hint, title, meta, at: Date.now() };
    try { sessionStorage.setItem(KEY, JSON.stringify(payload)); } catch { /* private mode */ }
    const view = VIEW[hint];
    if (view) {
        const link = document.querySelector<HTMLElement>(`.sub-nav-item[data-view="${view}"]`);
        if (link) link.click();
    }
    document.dispatchEvent(new CustomEvent('prvail:attention-action', { detail: payload }));
}

/** Read and clear any pending attention context. Returns null if none or older than 2 minutes. */
export function consumeAttention(): AttentionPayload | null {
    try {
        const raw = sessionStorage.getItem(KEY);
        if (!raw) return null;
        sessionStorage.removeItem(KEY);
        const p = JSON.parse(raw) as AttentionPayload;
        if (!p || Date.now() - (p.at || 0) > 120000) return null;
        return p;
    } catch { return null; }
}
