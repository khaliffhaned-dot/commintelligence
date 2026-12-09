// Live push to open browsers. One Durable Object holds the open WebSockets (WebSocket Hibernation, so idle sockets cost nothing); the queue
// consumer tells it when new coverage has been stored, and it passes a small message to every browser. The message carries no headlines, only
// that something arrived: the browser then reads what it is allowed to see through the normal, signed-in API.
import { DurableObject } from 'cloudflare:workers';

export class LiveHub extends DurableObject {
    async fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === '/publish' && request.method === 'POST') {
            const msg = await request.text();
            let sent = 0;
            for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg.slice(0, 500)); sent++; } catch { /* a closed socket is cleaned up by the runtime */ } }
            return Response.json({ sent });
        }
        if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket.', { status: 426 });
        if (this.ctx.getWebSockets().length >= 500) return new Response('Busy.', { status: 503 });
        const pair = new WebSocketPair();
        this.ctx.acceptWebSocket(pair[1]);
        return new Response(null, { status: 101, webSocket: pair[0] });
    }
    // Browsers only listen. Anything they send is ignored; a ping is answered so the connection stays open through proxies.
    webSocketMessage(ws, message) { if (message === 'ping') { try { ws.send('pong'); } catch { /* closed */ } } }
    webSocketClose(ws) { try { ws.close(); } catch { /* already closed */ } }
}
