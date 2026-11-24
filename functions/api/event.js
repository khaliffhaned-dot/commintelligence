import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { track } from '../_lib/metrics.js';

// POST /api/event { event, label? }
// Usage events that only the browser can see, such as a PDF report being exported (the PDF is built in the browser). Only the names below
// are accepted, the label is a short plain word, nothing about the report's content is sent, and it is counted against the organisation.
export const EVENTS = ['report_export'];

export async function onRequestPost({ request, env, data }) {
    const orgId = data.auth.org.id;
    let b; try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const event = String((b && b.event) || '');
    if (!EVENTS.includes(event)) return json({ error: 'Unknown event.' }, 400);
    const label = String((b && b.label) || '').replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 40);
    if (!(await allowAttempt(env, `event:${orgId}:${data.auth.user.id}`, 120, 3600))) return json({ ok: true, counted: false });
    track(env, event, [label], [1], orgId);
    return json({ ok: true, counted: true });
}
