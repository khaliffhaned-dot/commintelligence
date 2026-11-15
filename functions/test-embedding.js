export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => ({}));
  const query = body.query || 'test';
  try {
    const response = await env.AI.run('@cf/google/embeddinggemma-2', { input: [query] });
    return Response.json({ ok: true, embeddingLength: response.data?.[0]?.embedding?.length });
  } catch (err) {
    return Response.json({ error: err.message, stack: err.stack }, { status: 500 });
  }
}
