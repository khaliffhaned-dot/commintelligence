import { json } from '../_lib/intel.js';
import { route } from '../_lib/ai-router.js';
import { embedTexts, EMBED_DIM } from '../_lib/semantic.js';

// POST /api/rag { query, topK? } -> retrieve from R2 docs + generate answer
// PUT /api/rag { key, content } -> store a document in R2 and embed it
export async function onRequestPost({ request, env, data }) {
    if (!env.REPORTS || !env.AI || !env.VECTORIZE) return json({ error: 'R2, AI, or Vectorize not configured.' }, 500);
    const body = await request.json().catch(() => ({}));
    const query = String(body.query || '').trim().slice(0, 500);
    if (!query) return json({ error: 'Query required.' }, 400);

    const topK = Math.min(8, Math.max(1, Number(body.topK) || 4));
    const [vec] = await embedTexts(env, [query]);
    const res = await env.VECTORIZE.query(vec, { topK, returnMetadata: 'all', filter: { type: 'doc' } });
    const matches = (res.matches || []).filter((m) => m.score >= 0.35);

    if (!matches.length) return json({ answer: 'No relevant documents found.', sources: [], grounded: 0 });

    const chunks = [];
    for (const m of matches) {
        const key = m.metadata?.key;
        if (!key) continue;
        const obj = await env.REPORTS.get(key);
        if (obj) chunks.push({ key, text: await obj.text(), score: m.score });
    }

    const context = chunks.map((c, i) => `[${i + 1}] ${c.text.slice(0, 800)}`).join('\n\n');
    const prompt = `Answer the question using only the context below. If the context does not contain the answer, say so. Cite sources as [1], [2], etc.\n\nContext:\n${context}\n\nQuestion: ${query}\n\nReturn JSON: { "answer": "..." }`;

    try {
        const { result } = await route(env, 'text.summarize', { messages: [{ role: 'user', content: prompt }] }, { orgId: data?.auth?.org?.id });
        const parsed = typeof result === 'string' ? JSON.parse(result.replace(/```json?/g, '').trim()) : result;
        return json({ answer: parsed.answer || 'Could not generate answer.', sources: chunks.map((c) => c.key), grounded: chunks.length });
    } catch (e) {
        return json({ error: String(e.message || e).slice(0, 120) }, 500);
    }
}

export async function onRequestPut({ request, env }) {
    if (!env.REPORTS || !env.AI || !env.VECTORIZE) return json({ error: 'R2, AI, or Vectorize not configured.' }, 500);
    const body = await request.json().catch(() => ({}));
    const key = String(body.key || '').trim().slice(0, 200);
    const content = String(body.content || '').trim();
    if (!key || !content) return json({ error: 'Key and content required.' }, 400);

    await env.REPORTS.put(`docs/${key}`, content, { httpMetadata: { contentType: 'text/plain' } });

    // Chunk and embed
    const chunks = content.match(/.{1,500}/g) || [content];
    const vectors = await embedTexts(env, chunks.slice(0, 20));
    await env.VECTORIZE.upsert(vectors.map((v, i) => ({
        id: `doc-${key}-${i}`,
        values: v,
        metadata: { type: 'doc', key: `docs/${key}`, chunk: i }
    })));

    return json({ ok: true, key: `docs/${key}`, chunks: Math.min(chunks.length, 20) });
}
