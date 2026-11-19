import { json, SECTORS } from '../_lib/intel.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { SiteError, detectFromSite, normalizeWebsite } from '../_lib/site.js';

const PER_ORG_PER_HOUR = 30;
const PER_ORG_PER_DAY = 150; // each call fetches a web page and uses the AI model

// POST /api/client-detect { url }
// Reads the client's website and suggests an industry sector and the names the business is known by, to pre-fill the
// onboarding form. Nothing is saved. The result is a suggestion for the person to check.
export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const site = normalizeWebsite(b.url);
    if (site.error) return json({ error: site.error }, 400);
    if (!env.AI) return json({ error: 'Detection is not available right now. Choose the industry yourself.', code: 'unavailable' }, 503);

    const orgId = data.auth.org.id;
    if (!(await allowAttempt(env, `site-h:${orgId}`, PER_ORG_PER_HOUR, 3600)) || !(await allowAttempt(env, `site-d:${orgId}`, PER_ORG_PER_DAY, 86400))) {
        return json({ error: 'Too many website checks. Try again later, or choose the industry yourself.', code: 'rate_limited' }, 429);
    }
    const quota = await consume(env, data.auth, 'client_detect');
    if (!quota.ok) return limitResponse(quota, 'client_detect');
    try {
        const d = await detectFromSite(env, site.url);
        return json({ url: site.url, sector: d.sector, confidence: d.confidence, description: d.description, names: d.names, siteName: d.siteName, sectors: SECTORS }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        if (e instanceof SiteError) return json({ error: e.message, code: e.code, url: site.url }, e.code === 'detect_failed' || e.code === 'empty' ? 422 : 502);
        console.error('site detection failed', e && e.message);
        return json({ error: 'Could not check the website. Choose the industry yourself.', code: 'failed', url: site.url }, 502);
    }
}
