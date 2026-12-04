import { json } from '../_lib/intel.js';
import { CLIENT_INDUSTRIES } from '../_lib/industries.js';
import { allowAttempt } from '../_lib/auth.js';
import { consume, limitResponse } from '../_lib/plans.js';
import { SiteError, detectFromDescription, detectFromSite, fetchLogo, logoServiceUrl, normalizeWebsite, organisationFromDomain } from '../_lib/site.js';

/** The site's own logo when it has one; otherwise the icon a public favicon service holds for the domain. Null when neither works. */
const logoFor = async (url, found) => found || (url ? await fetchLogo([logoServiceUrl(url)]) : null);

const PER_ORG_PER_HOUR = 30;
const PER_ORG_PER_DAY = 150; // each call fetches a web page and uses the AI model

/** Every name worth starting a watchlist with: the organisation's own names first, then what the model found. Distinct, at most six. */
function allNames(org, modelNames = [], pageNames = []) {
    const seen = new Set(), out = [];
    for (const n of [org && org.name, org && org.legalName, ...pageNames, ...((org && org.aliases) || []), ...modelNames]) {
        const t = String(n || '').trim();
        const k = t.toLowerCase();
        if (t.length >= 2 && !seen.has(k)) { seen.add(k); out.push(t); }
    }
    return out.slice(0, 6);
}

// POST /api/client-detect { url }
// Reads the client's website and works out WHO the organisation is (its name, legal name and other names, from the page's structured data,
// site-name tags, title, copyright line and domain) and which industry sector it is in. It pre-fills the onboarding form. Nothing is saved.
// The result is a suggestion for the person to check.
// Even when the page cannot be read or the sector cannot be worked out, the response still carries `organisation` (at the least, the name the
// domain suggests), so the form can be started from the address alone.
export async function onRequestPost({ request, env, data }) {
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    // `description` is the way out for a site that cannot be read at all (it blocks readers and has no archived copy): the person writes a
    // sentence or two about the business and the model suggests the industry from that. No address is needed then.
    const wantsDescription = typeof b.description === 'string';
    const site = wantsDescription && !b.url ? { url: null } : normalizeWebsite(b.url);
    if (site.error) return json({ error: site.error }, 400);
    const description = wantsDescription ? b.description.replace(/\s+/g, ' ').trim() : '';
    if (wantsDescription && description.length < 10) return json({ error: 'Describe what the business does in a sentence or two.', code: 'too_short' }, 400);
    if (!env.AI) return json({ error: 'Detection is not available right now. Choose the industry yourself.', code: 'unavailable', organisation: site.url ? organisationFromDomain(site.url) : null }, 503);

    const orgId = data.auth.org.id;
    if (!(await allowAttempt(env, `site-h:${orgId}`, PER_ORG_PER_HOUR, 3600)) || !(await allowAttempt(env, `site-d:${orgId}`, PER_ORG_PER_DAY, 86400))) {
        return json({ error: 'Too many website checks. Try again later, or choose the industry yourself.', code: 'rate_limited' }, 429);
    }
    const quota = await consume(env, data.auth, 'client_detect');
    if (!quota.ok) return limitResponse(quota, 'client_detect');
    try {
        if (wantsDescription) {
            const d = await detectFromDescription(env, { name: b.name, description });
            return json({ url: site.url, sector: d.sector, confidence: d.confidence, description: d.description, names: allNames(null, d.names), via: 'description', sectors: CLIENT_INDUSTRIES }, 200, { 'Cache-Control': 'no-store' });
        }
        const d = await detectFromSite(env, site.url);
        const organisation = d.organisation && d.organisation.name ? d.organisation : organisationFromDomain(site.url);
        return json({ url: site.url, organisation, sector: d.sector, confidence: d.confidence, description: d.description, names: allNames(organisation, d.names, d.pageNames), logo: await logoFor(site.url, d.logo), siteName: d.siteName, via: d.via, archivedAt: d.archivedAt, sectors: CLIENT_INDUSTRIES }, 200, { 'Cache-Control': 'no-store' });
    } catch (e) {
        const organisation = e && e.organisation && e.organisation.name ? e.organisation : (site.url ? organisationFromDomain(site.url) : null);
        // A website that cannot be read (it blocks automatic readers, is down, is not a page) is a problem with what the person typed, not a
        // failure of ours, so it is a 422 and never a 502/504: those are what a gateway answers, and an intermediary may replace them with its
        // own page, which the browser cannot read. The body always carries the message and the name the address suggests.
        if (e instanceof SiteError) return json({ error: e.message, code: e.code, url: site.url, organisation, names: allNames(organisation, [], e && e.pageNames), logo: await logoFor(site.url, e && e.logo) }, 422);
        console.error('site detection failed', e && e.message);
        return json({ error: 'Could not check the website. Choose the industry yourself.', code: 'failed', url: site.url, organisation, names: allNames(organisation) }, 500);
    }
}
