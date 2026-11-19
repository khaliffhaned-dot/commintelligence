// Semantic (meaning-based) search over stored articles: Workers AI multilingual embeddings + Vectorize.
// The embedding model understands English, Malay, Chinese and Tamil, so a query in one language can find stories in another.
//
// THE DIMENSION RULE. A Vectorize index is created for one vector size and can never change it, so the embedding model must produce exactly
// that many values per text. The commet-news index holds EMBED_DIM (1024) values per vector. This used to name a model id that does not
// exist, so embedding failed on every run, silently, and most articles were never indexed. Now:
//   - the model is one that produces EMBED_DIM values;
//   - every vector is checked before it is stored, and the index's own size is checked before any model is paid for;
//   - a failure is written to meta ('embed_error') instead of only to a log, and cleared by the next success;
//   - changing the model (EMBED_TAG) re-embeds everything once, because vectors from different models cannot be compared.
import { runAI } from './airun.js';

const EMBED_MODEL = '@cf/baai/bge-m3'; // multilingual, 1024 values per text
export const EMBED_DIM = 1024;
export const EMBED_TAG = 'bge-m3-1024'; // bump when the model changes: every article is then embedded again
export const EMBED_BATCH = 32;
export const EMBED_PER_RUN = 320;
const MIN_SCORE = 0.4;                 // below this a match is more noise than signal

export const semanticAvailable = (env) => !!(env.VECTORIZE && env.AI);

export async function embedTexts(env, texts) {
    const out = await runAI(env, EMBED_MODEL, { text: texts }, 86400);
    if (!out || !Array.isArray(out.data)) throw new Error('embedding model returned no data');
    if (out.data.length !== texts.length) throw new Error(`embedding model returned ${out.data.length} vectors for ${texts.length} texts`);
    const bad = out.data.find((v) => !Array.isArray(v) || v.length !== EMBED_DIM);
    if (bad) throw new Error(`embedding size mismatch: the model returned ${Array.isArray(bad) ? bad.length : 'no'} values per text but the search index holds ${EMBED_DIM}`);
    return out.data;
}

const setMeta = (env, key, value) => env.DB.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, String(value)).run();
const getMeta = async (env, key) => { const r = await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first(); return r ? r.value : null; };

/**
 * Embeds and stores any articles that are not yet in the index, newest first. Returns how many were added.
 * Records what went wrong in meta ('embed_error', 'embed_error_at') and rethrows; a successful run clears it.
 */
export async function embedPending(env, limit = EMBED_PER_RUN) {
    if (!semanticAvailable(env)) return 0;
    try {
        const added = await embedBatches(env, limit);
        await env.DB.prepare("DELETE FROM meta WHERE key IN ('embed_error', 'embed_error_at')").run();
        return added;
    } catch (e) {
        try { await setMeta(env, 'embed_error', String((e && e.message) || e).slice(0, 200)); await setMeta(env, 'embed_error_at', Math.floor(Date.now() / 1000)); } catch { /* the error is still thrown below */ }
        throw e;
    }
}

async function embedBatches(env, limit) {
    // The index must hold the size this model produces. Checked before any model is paid for.
    if (typeof env.VECTORIZE.describe === 'function') {
        const info = await env.VECTORIZE.describe();
        const have = info && (info.dimensions ?? (info.config && info.config.dimensions));
        if (Number.isFinite(have) && have !== EMBED_DIM) throw new Error(`the search index holds ${have} values per vector but the embedding model produces ${EMBED_DIM}: the index must be recreated at ${EMBED_DIM}`);
    }
    // A different model than last time: its vectors are not comparable with the stored ones, so every article is embedded again.
    if ((await getMeta(env, 'embed_model')) !== EMBED_TAG) {
        await env.DB.prepare('UPDATE items SET embedded = 0 WHERE embedded <> 0').run();
        await setMeta(env, 'embed_model', EMBED_TAG);
    }
    const { results } = await env.DB.prepare('SELECT id, title, published_at FROM items WHERE embedded = 0 ORDER BY published_at DESC LIMIT ?').bind(limit).all();
    let added = 0;
    for (let i = 0; i < results.length; i += EMBED_BATCH) {
        const batch = results.slice(i, i + EMBED_BATCH);
        const vectors = await embedTexts(env, batch.map((r) => r.title));
        await env.VECTORIZE.upsert(batch.map((r, j) => ({ id: r.id, values: vectors[j], metadata: { p: r.published_at } })));
        const mark = env.DB.prepare('UPDATE items SET embedded = 1 WHERE id = ?');
        await env.DB.batch(batch.map((r) => mark.bind(r.id)));
        added += batch.length;
    }
    return added;
}

/** Most similar stored articles to a query, with a 0-1 similarity score. */
export async function semanticSearch(env, query, topK = 20, minScore = MIN_SCORE, diag = null) {
    if (!semanticAvailable(env)) return [];
    const [vec] = await embedTexts(env, [query]);
    const res = await env.VECTORIZE.query(vec, { topK, returnMetadata: 'none' });
    if (diag) { diag.raw = (res.matches || []).length; diag.topScore = res.matches && res.matches[0] ? res.matches[0].score : null; }
    const matches = (res.matches || []).filter((m) => m.score >= minScore);
    if (!matches.length) return [];
    const ids = matches.map((m) => m.id);
    const { results } = await env.DB.prepare(
        `SELECT id, title, url, source, published_at AS publishedAt, sentiment, sector FROM items WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all();
    const byId = new Map(results.map((r) => [r.id, r]));
    return matches.filter((m) => byId.has(m.id)).map((m) => ({ ...byId.get(m.id), score: Math.round(m.score * 100) / 100 }));
}
