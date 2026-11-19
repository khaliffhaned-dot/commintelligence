import { json } from '../_lib/intel.js';
import { loadClient } from '../_lib/clientaccess.js';
import { decodeLogo, logoKey } from '../_lib/clientstore.js';

// GET /api/client-logo?id=<clientId>&v=<version>
// Serves a client's logo to people who may see that client. The logo lives in R2 (or, for older clients, inline in the database).
// `v` only busts the browser cache when the client changes. Never public: it needs a session and the same access as the client itself.
export async function onRequestGet({ request, env, data }) {
    const id = new URL(request.url).searchParams.get('id');
    const client = await loadClient(env, data.auth, id, { columns: 'id, logo_key, logo_data_url', allowArchived: true });
    if (!client || !(client.logo_key || client.logo_data_url)) return json({ error: 'Not found.' }, 404);

    const safe = {
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'private, max-age=3600',
    };
    if (client.logo_key && env.REPORTS) {
        const obj = await env.REPORTS.get(logoKey(data.auth.org.id, client.id));
        if (obj) return new Response(obj.body, { headers: { ...safe, 'Content-Type': (obj.httpMetadata && obj.httpMetadata.contentType) || 'image/png' } });
    }
    const legacy = decodeLogo(client.logo_data_url);
    if (!legacy) return json({ error: 'Not found.' }, 404);
    return new Response(legacy.bytes, { headers: { ...safe, 'Content-Type': legacy.type } });
}
