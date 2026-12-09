// What the one-minute trigger does for the live sources. Off unless LIVE_SOURCES=on. Written without the Workers runtime so it can be tested.
import { pageSources } from '../../functions/_lib/pagereader.js';
import { hashtagOf, instagramConfigured, telegramChannels, threadsConfigured, watchTerms } from '../../functions/_lib/livesources.js';

export const liveSourcesOn = (env) => String((env && env.LIVE_SOURCES) || '').trim().toLowerCase() === 'on';

/** The jobs for this minute: every public Telegram channel, one Threads term (rotating, to stay under its daily query limit), and a tagging sweep. */
export async function liveJobs(env, minute = Math.floor(Date.now() / 60000)) {
    const jobs = telegramChannels(env).map((handle) => ({ body: { type: 'telegram-public', handle }, contentType: 'json' }));
    if (threadsConfigured(env)) {
        const terms = await watchTerms(env);
        if (terms.length) jobs.push({ body: { type: 'threads', term: terms[minute % terms.length] }, contentType: 'json' });
    }
    if (minute % 5 === 0) for (const url of pageSources(env)) jobs.push({ body: { type: 'page', url }, contentType: 'json' });
    // Instagram: one hashtag every five minutes, rotating through the first 20 watched terms that make a hashtag (Instagram allows 30 different hashtags a week).
    if (instagramConfigured(env) && minute % 5 === 0) {
        const tags = (await watchTerms(env)).filter((t) => hashtagOf(t)).slice(0, 20);
        if (tags.length) jobs.push({ body: { type: 'instagram', term: tags[(minute / 5) % tags.length] }, contentType: 'json' });
    }
    jobs.push({ body: { type: 'social-tag' }, contentType: 'json' });
    return jobs;
}

/** Queues this minute's jobs and wakes the live-stream listener. Never throws: a failure here must not stop the alerts consumer. */
export async function runLive(env, now = Date.now()) {
    if (!liveSourcesOn(env)) return { skipped: true };
    const out = { queued: 0, stream: null };
    try { const jobs = await liveJobs(env, Math.floor(now / 60000)); if (env.TASKS) { await env.TASKS.sendBatch(jobs); out.queued = jobs.length; } } catch (e) { out.error = String((e && e.message) || e).slice(0, 120); }
    try { if (env.LIVE_STREAM) { const stub = env.LIVE_STREAM.get(env.LIVE_STREAM.idFromName('main')); out.stream = await (await stub.fetch('https://live/ensure')).json(); } } catch (e) { out.streamError = String((e && e.message) || e).slice(0, 120); }
    return out;
}
