import { json } from '../../_lib/intel.js';
import { pruneExpired } from '../../_lib/auth.js';
import { purgeArchivedClients } from '../../_lib/clientstore.js';
import { onRequestPost as pullNews } from '../pull.js';
import { onRequestPost as pullSocial } from '../pull-social.js';

// POST /api/cron/pull   (header X-Cron-Secret; see functions/api/_middleware.js and cron-worker/)
// Runs the news pull and the social pull on a schedule, then clears expired sessions and tokens. The pulls keep their own
// cooldowns, so calling this more often than they allow is harmless.
export async function onRequestPost({ env }) {
    const data = { cron: true };
    const read = async (res) => { try { return await res.json(); } catch { return { error: 'unreadable response' }; } };
    const news = await read(await pullNews({ env, data }));
    const social = await read(await pullSocial({ env, data }));
    let pruned = true;
    try { await pruneExpired(env); } catch (e) { pruned = false; console.error('prune failed', e && e.message); }
    // Clients archived for more than 30 days are permanently deleted (with everything that belongs to them).
    try { await purgeArchivedClients(env); } catch (e) { pruned = false; console.error('client purge failed', e && e.message); }
    return json({
        ok: !news.error && !social.error,
        news: news.error ? { error: String(news.error).slice(0, 160) } : { skipped: !!news.skipped, nextPullInSeconds: news.nextPullInSeconds ?? 0, newItems: news.newItems ?? 0, tagged: news.tagged ?? 0, untaggedRemaining: news.untaggedRemaining ?? 0 },
        social: social.error ? { error: String(social.error).slice(0, 160) } : { skipped: !!social.skipped, configured: social.configured !== false, newPosts: social.newPosts ?? 0 },
        pruned,
    });
}
