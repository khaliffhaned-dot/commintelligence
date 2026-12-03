import { json } from '../../_lib/intel.js';
import { allowAttempt, clientIp } from '../../_lib/auth.js';
import { answerPublic, cleanQuestion, CONTACT, MAX_QUESTION } from '../../_lib/vai-public.js';

// GET /api/public/vai?q=...
//
// V.Ai for visitors of the landing page. No session and no data of anyone's: it answers only about PRVAiL itself, from a fixed set of facts
// (functions/_lib/vai-public.js). It is a GET because the public area is read-only by design, so the question is short and nothing is stored.
// A public AI endpoint can be abused, so it is capped three ways: the question length, a few questions per visitor per hour, and a daily
// ceiling for the whole site. When a cap is reached it says so and gives the contact address instead of answering.
const PER_VISITOR_PER_HOUR = 12;
const SITE_PER_DAY = 600;

export async function onRequestGet({ request, env }) {
    const url = new URL(request.url);
    const q = cleanQuestion(url.searchParams.get('q'));
    if (q.length < 2) return json({ error: 'Type a question.' }, 400, { 'Cache-Control': 'no-store' });
    if (String(url.searchParams.get('q') || '').length > MAX_QUESTION * 2) return json({ error: `Keep the question under ${MAX_QUESTION} characters.` }, 400, { 'Cache-Control': 'no-store' });
    if (!env.AI) return json({ error: `V.Ai is not available right now. Write to ${CONTACT}.` }, 503, { 'Cache-Control': 'no-store' });
    if (!(await allowAttempt(env, `vai:${clientIp(request)}`, PER_VISITOR_PER_HOUR, 3600))) {
        return json({ error: `That is the limit of ${PER_VISITOR_PER_HOUR} questions an hour. Try again later, or write to ${CONTACT}.` }, 429, { 'Cache-Control': 'no-store' });
    }
    if (!(await allowAttempt(env, 'vai:site', SITE_PER_DAY, 86400))) {
        return json({ error: `V.Ai has reached its limit for today. Write to ${CONTACT} and a person will reply.` }, 429, { 'Cache-Control': 'no-store' });
    }
    try {
        return json({ answer: await answerPublic(env, q) }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        console.error('vai public failed', e && e.message);
        return json({ error: `V.Ai could not answer just now. Write to ${CONTACT}.` }, 502, { 'Cache-Control': 'no-store' });
    }
}
