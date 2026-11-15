export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => ({}));
  const query = body.query || 'test';
  const embedding = await env.AI.run('@cf/google/embeddinggemma-2', { text: query });
  return Response.json({ ok: true, embeddingLength: embedding.data?.length || embedding.length });
}
