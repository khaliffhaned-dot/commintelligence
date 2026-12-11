import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { channelStatus, checkTelegramChannel, matches, watchTerms } from '../_lib/livesources.js';

// GET  /api/telegram-health            -> every Telegram channel the cron worker has read, how it answered last time, and whether the bot webhook is switched on
// POST /api/telegram-health {handle}   -> reads one public channel right now (up to 10 an hour per organisation) and says what it found. It does not change the saved record, so a manual check never hides a stopped cron worker.
// The cron worker records each read in channel_health. This page shows it in plain words so a dead, private or renamed channel is not silent.
const HANDLE = /^[A-Za-z0-9_]{4,32}$/;

export async function onRequestGet({ env }) {
    const now = Math.floor(Date.now() / 1000);
    const { results } = await env.DB.prepare("SELECT handle, last_run AS lastRun, last_ok AS lastOk, last_http AS lastHttp, messages, with_text AS withText, matched, newest_post_at AS newest, last_error AS lastError, failures FROM channel_health WHERE source = 'telegram' ORDER BY handle").all();
    const stored = await env.DB.prepare("SELECT label, COUNT(*) AS n, MAX(published_at) AS latest FROM social_posts WHERE channel = 'telegram' GROUP BY label").all();
    const byLabel = new Map((stored.results || []).map((r) => [String(r.label || '').toLowerCase(), r]));
    const channels = (results || []).map((r) => {
        const st = channelStatus({ last_run: r.lastRun, last_ok: r.lastOk, messages: r.messages, matched: r.matched, last_error: r.lastError, failures: r.failures }, now);
        const s = byLabel.get(r.handle.toLowerCase());
        return { handle: r.handle, state: st.state, label: st.label, hint: st.hint, lastRun: r.lastRun, lastHttp: r.lastHttp, messages: r.messages, withText: r.withText, matched: r.matched, newest: r.newest, stored: s ? s.n : 0, lastStored: s ? s.latest : null };
    });
    const working = channels.filter((c) => c.state === 'working').length;
    return json({ webhook: { enabled: !!env.TELEGRAM_WEBHOOK_SECRET }, channels, summary: { total: channels.length, working, needAttention: channels.length - working } }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    let b; try { b = await request.json(); } catch { return json({ error: 'Send JSON: { "handle": "channelname" }.' }, 400); }
    const handle = String((b && b.handle) || '').trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\/(s\/)?/i, '');
    if (!HANDLE.test(handle)) return json({ error: 'That is not a Telegram channel name. Use letters, numbers and underscores, 4 to 32 characters.' }, 400);
    if (!(await allowAttempt(env, `tg-check:${data.auth.org.id}`, 10, 3600))) return json({ error: 'Too many checks. Try again in an hour.' }, 429);
    const r = await checkTelegramChannel(handle);
    const terms = await watchTerms(env);
    const hits = r.posts.filter((p) => matches(p.text, terms)).length;
    const st = channelStatus({ last_run: 1, last_ok: r.ok ? 1 : null, messages: r.messages, matched: hits, last_error: r.error, failures: r.ok ? 0 : 2 }, 1);
    return json({ handle, ok: r.ok, state: st.state, label: st.label, hint: st.hint, http: r.http, messages: r.messages, withText: r.withText, matched: hits, newest: r.newest || null });
}
