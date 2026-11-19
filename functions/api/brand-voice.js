import { json } from '../_lib/intel.js';
import { requireOwner } from '../_lib/roles.js';
import { auditAs } from '../_lib/audit.js';
import { cleanBrand } from '../lib/draft.js';
import { loadBrandVoice } from './draft.js';

// GET /api/brand-voice            -> this organisation's brand voice (empty fields when none is set)
// PUT /api/brand-voice            { tone?, bannedWords?, readingLevel?, examples? }   (owner only; replaces the stored voice)
// The brand voice is applied to every draft the organisation generates, unless a request sends its own.
export async function onRequestGet({ env, data }) {
    const stored = await loadBrandVoice(env, data.auth.org.id);
    return json({ brand: cleanBrand(stored), set: !!stored }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPut({ request, env, data }) {
    const denied = requireOwner(data);
    if (denied) return denied;
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    if (!b || typeof b !== 'object') return json({ error: 'Body must be JSON.' }, 400);
    if (b.examples !== undefined && !Array.isArray(b.examples)) return json({ error: 'Examples must be a list of past copy.' }, 400);
    const brand = cleanBrand(b);
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
        `INSERT INTO brand_voice (org_id, tone, banned_words, reading_level, examples, updated_by, updated_at) VALUES (?,?,?,?,?,?,?)
         ON CONFLICT(org_id) DO UPDATE SET tone = excluded.tone, banned_words = excluded.banned_words, reading_level = excluded.reading_level, examples = excluded.examples, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    ).bind(data.auth.org.id, brand.tone || null, JSON.stringify(brand.bannedWords), brand.readingLevel || null, JSON.stringify(brand.examples), data.auth.user.id, now).run();
    await auditAs(env, data, request, 'brand_voice.update', null, `${brand.bannedWords.length} banned words, ${brand.examples.length} examples`);
    return json({ ok: true, brand });
}
