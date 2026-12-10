import { SECTORS, SENTIMENTS, AUDIENCES, extractJson } from './intel.js';
import { route } from './ai-router.js';
import { RISKS, normalizeRisk } from './risk.js';
import { planBatch, replyOf } from './tag-routing.js';

const safeSlice = (s, n) => {
  const str = String(s ?? "").toWellFormed();
  const cps = Array.from(str);
  return cps.length <= n ? str : cps.slice(0, n).join("");
};

/**
 * Tags a batch of short texts (headlines, comments, posts, messages) with sector, sentiment, stakeholder audience and an optional
 * risk flag. `batch` is an array of { text }. Returns one tag object per input, with null for anything the model got wrong.
 * The risk flag is advisory and deliberately conservative: it is read from the text alone, and anything doubtful is "none".
 */
export async function classify(env, batch, kind = 'news headlines') {
    const plan = planBatch(batch, env);
    if (plan.length === 1) return classifyGroup(env, batch, kind, plan[0].models);
    // Chinese and Tamil headlines go to the model that reads them best; the parts run together and are put back in the original order.
    const parts = await Promise.all(plan.map((p) => classifyGroup(env, p.indexes.map((i) => batch[i]), kind, p.models)));
    const out = new Array(batch.length);
    plan.forEach((p, k) => p.indexes.forEach((i, j) => { out[i] = parts[k][j]; }));
    return out;
}

async function classifyGroup(env, batch, kind, models) {
    const list = batch.map((it, i) => `${i}. ${safeSlice(String(it.text).replace(/\s+/g, ' '), 300)}`).join('\n');
    const prompt = `Classify these Malaysian ${kind}. They may be in English, Malay, Chinese, Tamil or mixed ("rojak").
For each, return:
- "sector": exactly one of ${JSON.stringify(SECTORS)}. Pick the best-fitting one. Use "Other" for general news that fits none of the specific sectors (crime, sports, entertainment, human interest, accidents, weather); use "Regulation & Policy" for government, politics, law and public administration.
- "sentiment": tone toward the main subject, one of ${JSON.stringify(SENTIMENTS)}
- "audience": the stakeholder audience it chiefly concerns, one of ${JSON.stringify(AUDIENCES)}
- "risk": one of ${JSON.stringify(RISKS)}, and "risk_confidence": a number from 0 to 100.
Risk rules. Judge only the words of the text itself; do not guess at who wrote it or what is true.
  "scam": the text itself is a scam attempt (fake prize, investment or job offer, phishing, "transfer money / click this link", Macau scam).
  "impersonation": the text itself claims to be a bank, government body, company or person it is probably not, to win trust.
  "hate_racial": the text itself attacks or demeans people for race, religion or ethnicity (ONSA / fitnah: "3R" - race, religion, royalty).
  "other_harmful": the text itself threatens, harasses, doxxes or encourages violence or self-harm.
  Use "none" for everything else. A news report ABOUT a scam, hate speech or crime is "none". Criticism, anger, satire, rude words or political opinion are "none". If you are unsure, answer "none".
Texts:
${list}
Return only JSON: {"results":[{"i":0,"sector":"...","sentiment":"...","audience":"...","risk":"none","risk_confidence":0}]}`;
    // The router picks the model for tagging (with a backup if it fails) and logs the call. An operator's AI_TEXT_MODEL still wins, alone.
    const { result: out } = await route(env, 'text.tagging', {
        messages: [
            { role: 'system', content: 'You are a precise, conservative media analyst for Malaysia. Reply with one valid JSON object only.' },
            { role: 'user', content: prompt },
        ],
    }, { models });
    const raw = replyOf(out);
    const parsed = raw && typeof raw === 'object' ? raw : extractJson(raw);
    const results = Array.isArray(parsed.results) ? parsed.results : [];
    const byIndex = new Map(results.map((r) => [Number(r.i), r]));
    return batch.map((_, i) => {
        const r = byIndex.get(i) || {};
        const { risk, conf } = normalizeRisk(r);
        return {
            // Every classified item gets a sector; an off-list or missing value becomes the catch-all "Other" rather than a blank.
            sector: SECTORS.includes(r.sector) ? r.sector : 'Other',
            sentiment: SENTIMENTS.includes(r.sentiment) ? r.sentiment : null,
            audience: AUDIENCES.includes(r.audience) ? r.audience : null,
            risk, riskConf: conf,
        };
    });
}
