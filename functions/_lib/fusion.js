// Bayesian signal fusion for Malaysian communications intelligence.
// Combines evidence from multiple channels (public news, client WhatsApp, social)
// into a posterior belief about sentiment polarity or risk presence.
// Uses a Beta-Binomial conjugate model so updates are closed-form and auditable.

/**
 * Beta distribution parameters. α = successes + prior, β = failures + prior.
 * Mean = α / (α + β). Variance = αβ / [(α+β)²(α+β+1)].
 */
export function betaMean(alpha, beta) {
    const t = alpha + beta;
    return t > 0 ? alpha / t : 0.5;
}

export function betaVariance(alpha, beta) {
    const t = alpha + beta;
    if (t <= 1) return 0.25;
    return (alpha * beta) / (t * t * (t + 1));
}

/** Approximate 95% credible interval via mean ± 1.96 * sd (normal approx, good for n > 10). */
export function betaCredibleInterval(alpha, beta, z = 1.96) {
    const mean = betaMean(alpha, beta);
    const sd = Math.sqrt(betaVariance(alpha, beta));
    return {
        mean,
        lower: Math.max(0, mean - z * sd),
        upper: Math.min(1, mean + z * sd),
        sd,
    };
}

/**
 * Sequential Bayesian update of a Beta prior with a batch of weighted evidence.
 * @param {{alpha: number, beta: number}} prior
 * @param {{positive: number, negative: number, weight?: number}} evidence
 *   weight multiplies the effective sample size (source reliability / recency).
 * @returns {{alpha: number, beta: number}}
 */
export function updateBeta(prior, evidence) {
    const w = evidence.weight == null ? 1 : Math.max(0, evidence.weight);
    return {
        alpha: prior.alpha + (evidence.positive || 0) * w,
        beta: prior.beta + (evidence.negative || 0) * w,
    };
}

/**
 * Fuse multiple evidence sources into a single posterior.
 * @param {Array<{channel: string, positive: number, negative: number, weight?: number, reliability?: number}>} sources
 * @param {{alpha?: number, beta?: number}} [prior]  default uniform Beta(1,1)
 * @returns {object} posterior summary
 */
export function fuseSentiment(sources, prior = { alpha: 1, beta: 1 }) {
    let post = { alpha: prior.alpha ?? 1, beta: prior.beta ?? 1 };
    const breakdown = [];

    for (const s of sources) {
        const weight = (s.weight ?? 1) * (s.reliability ?? 1);
        const before = { ...post };
        post = updateBeta(post, {
            positive: s.positive || 0,
            negative: s.negative || 0,
            weight,
        });
        breakdown.push({
            channel: s.channel || 'unknown',
            positive: s.positive || 0,
            negative: s.negative || 0,
            weight,
            priorMean: betaMean(before.alpha, before.beta),
            posteriorMean: betaMean(post.alpha, post.beta),
        });
    }

    const ci = betaCredibleInterval(post.alpha, post.beta);
    const totalEvidence = sources.reduce((n, s) => n + (s.positive || 0) + (s.negative || 0), 0);

    return {
        alpha: Math.round(post.alpha * 100) / 100,
        beta: Math.round(post.beta * 100) / 100,
        mean: Math.round(ci.mean * 1000) / 1000,          // P(positive)
        lower: Math.round(ci.lower * 1000) / 1000,
        upper: Math.round(ci.upper * 1000) / 1000,
        netSentiment: Math.round((ci.mean * 2 - 1) * 1000) / 10, // -100 to +100
        confidence: Math.round((1 - ci.sd * 2) * 100) / 100,     // rough 0-1
        sampleSize: totalEvidence,
        breakdown,
    };
}

/**
 * Convenience: fuse risk presence (Beta on "harmful" vs "none").
 * positive = count of flagged items, negative = count of clean items.
 */
export function fuseRisk(sources, prior = { alpha: 1, beta: 4 }) {
    // Slightly sceptical prior (more weight on "none")
    return fuseSentiment(sources, prior);
}
