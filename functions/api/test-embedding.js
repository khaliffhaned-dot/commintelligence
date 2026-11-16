export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => ({}));
  const query = body.query || 'test';
  try {
    const embedding = await env.AI.run('@cf/baai/embeddinggemma-2', { text: [query] });
    const len = Array.isArray(embedding.data) ? embedding.data[0]?.length : (embedding.data?.length || 0);
    return Response.json({ ok: true, embeddingLength: len });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
