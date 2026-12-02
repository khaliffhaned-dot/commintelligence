// The Email Worker handler: mail sent to an address routed to this Worker (Cloudflare Email Routing) becomes coverage as it arrives.
// Off unless EMAIL_INTAKE=on. Mail from a sender that is not on the allow-list is rejected at the door, so it never costs anything.
import PostalMime from 'postal-mime';
import { articlesFromEmail, senderAllowed } from '../../functions/_lib/emailintake.js';
import { watchTerms } from '../../functions/_lib/livesources.js';
import { storeFresh, tagItems } from '../../functions/_lib/ingest.js';
import { notifyHub } from './notify.js';
import { archiveItems } from '../../functions/_lib/archive.js';

export const emailIntakeOn = (env) => String((env && env.EMAIL_INTAKE) || '').trim().toLowerCase() === 'on';
const MAX_BYTES = 2 * 1024 * 1024;

/** Reads one message. `message` is Cloudflare's ForwardableEmailMessage: from, to, headers, raw (a stream), rawSize, setReject(). */
export async function handleEmail(message, env, { now = Math.floor(Date.now() / 1000) } = {}) {
    if (!emailIntakeOn(env)) { message.setReject('Not accepting mail.'); return { rejected: 'off' }; }
    if (!senderAllowed(message.from, env)) { message.setReject('Sender not allowed.'); return { rejected: 'sender' }; }
    const auth = String(message.headers.get('authentication-results') || '').toLowerCase();
    if (/dkim=fail|spf=fail|dmarc=fail/.test(auth)) { message.setReject('Failed sender checks.'); return { rejected: 'auth' }; }
    if (message.rawSize > MAX_BYTES) return { skipped: 'too large' };
    const mail = await PostalMime.parse(message.raw);
    const terms = await watchTerms(env);
    const articles = articlesFromEmail({ subject: mail.subject, html: mail.html, text: mail.text, date: mail.date }, terms, now);
    if (!articles.length) return { found: 0 };
    const fresh = await storeFresh(env, articles, now);
    const { tagged, taggedIds } = fresh.length ? await tagItems(env, { ids: fresh.map((f) => f.id) }) : { tagged: 0, taggedIds: [] };
    await archiveItems(env, taggedIds);
    await notifyHub(env, 'news', fresh.length);
    return { found: articles.length, added: fresh.length, tagged };
}
