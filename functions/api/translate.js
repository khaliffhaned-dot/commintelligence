import { json } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { route } from '../_lib/ai-router.js';
import { titleLanguage } from '../_lib/nlsearch.js';

// POST /api/translate { text } -> { translation, from }: a headline in Malay, Chinese or Tamil put into English (m2m100). Machine translation: read the original.
const NAMES = { ms: 'malay', zh: 'chinese', ta: 'tamil' };

export async function onRequestPost({ request, env, data }) {
    if (!env.AI) return json({ error: 'The AI is not available.' }, 503);
    const auth = data.auth;
    let b; try { b = await request.json(); } catch { return json({ error: 'Send JSON: { "text": "..." }.' }, 400); }
    const text = String((b && b.text) || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (text.length < 2) return json({ error: 'Nothing to translate.' }, 400);
    const from = titleLanguage(text);
    if (from === 'en') return json({ translation: text, from: 'en', unchanged: true });
    if (!(await allowAttempt(env, `tr:${auth.org.id}`, 120, 3600))) return json({ error: 'Too many translations. Try again later.' }, 429);
    const quota = await consume(env, auth, 'ai_request');
    if (!quota.ok) return limitResponse(quota, 'ai_request');
    try {
        const { result } = await route(env, 'translation', { text, source_lang: NAMES[from], target_lang: 'english' }, { orgId: auth.org.id, cacheTtl: 86400 });
        const out = String((result && (result.translated_text || result.translation)) || '').trim();
        if (!out) return json({ error: 'The translation came back empty.' }, 502);
        return json({ translation: out.slice(0, 600), from }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('translate failed', (e && e.message) || e);
        return json({ error: 'The translation could not be completed. Try again shortly.' }, 502);
    }
}
