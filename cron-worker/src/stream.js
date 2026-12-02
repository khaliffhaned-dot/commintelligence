// The always-on listener. One Durable Object keeps an outbound connection to Bluesky's public live stream (Jetstream) open around the clock,
// keeps only the posts that mention a watched client or term, and stores and tags them every few seconds. An alarm checks the connection and
// reconnects (replaying from the last cursor, so a drop loses nothing). The minute trigger calls /ensure so it also restarts after a deploy.
import { DurableObject } from 'cloudflare:workers';
import { notifyHub } from './notify.js';
import { matches, parseJetstream, storeSocial, tagSocial, watchTerms } from '../../functions/_lib/livesources.js';

const JETSTREAM = 'https://jetstream2.us-east.bsky.network/subscribe?wantedCollections=app.bsky.feed.post';
const FLUSH_MS = 15000;
const TERMS_MS = 600000;

export class LiveStream extends DurableObject {
    constructor(ctx, env) {
        super(ctx, env);
        this.socket = null; this.buffer = []; this.terms = []; this.termsAt = 0; this.lowered = [];
    }

    async fetch(request) {
        const path = new URL(request.url).pathname;
        if (path === '/ensure') { await this.connect(); await this.ctx.storage.setAlarm(Date.now() + FLUSH_MS); }
        return Response.json({ connected: !!this.socket, buffered: this.buffer.length, terms: this.terms.length });
    }

    async refreshTerms() {
        if (Date.now() - this.termsAt < TERMS_MS && this.terms.length) return;
        this.terms = await watchTerms(this.env); this.termsAt = Date.now(); this.lowered = this.terms;
    }

    async connect() {
        if (this.socket) return;
        await this.refreshTerms();
        if (!this.terms.length) return; // nothing to watch for yet: stay idle and cheap
        const cursor = await this.ctx.storage.get('cursor');
        const url = JETSTREAM + (cursor ? '&cursor=' + cursor : '');
        const res = await fetch(url, { headers: { Upgrade: 'websocket' } });
        const ws = res.webSocket;
        if (!ws) throw new Error('Jetstream did not upgrade the connection.');
        ws.accept();
        this.socket = ws;
        ws.addEventListener('message', (e) => this.onMessage(e));
        const drop = () => { if (this.socket === ws) this.socket = null; };
        ws.addEventListener('close', drop); ws.addEventListener('error', drop);
    }

    onMessage(e) {
        const raw = typeof e.data === 'string' ? e.data : '';
        if (!raw || !raw.includes('"app.bsky.feed.post"')) return;
        const low = raw.toLowerCase();
        if (!this.lowered.some((t) => low.includes(t))) return; // cheap check before parsing: almost every post is irrelevant
        try {
            const ev = JSON.parse(raw);
            const p = parseJetstream(ev);
            if (p && matches(p.text, this.terms)) this.buffer.push(p);
            if (ev.time_us) this.cursor = ev.time_us;
        } catch { /* a malformed event is skipped */ }
    }

    async alarm() {
        try {
            await this.connect();
            if (this.cursor) await this.ctx.storage.put('cursor', this.cursor);
            const batch = this.buffer.splice(0, this.buffer.length);
            if (batch.length) { const added = await storeSocial(this.env, batch); if (added) { await tagSocial(this.env, 24); await notifyHub(this.env, 'social', added); } }
        } catch (e) { console.error('live stream tick failed', e && e.message); this.socket = null; }
        await this.ctx.storage.setAlarm(Date.now() + FLUSH_MS);
    }
}
