// A circuit breaker for calls to services we do not control (GNews, a customer's webhook). When such a service keeps failing, stop
// calling it for a while instead of waiting on it every time, then test it carefully before trusting it again.
//
//   CLOSED     normal: calls go through; consecutive failures are counted
//   OPEN       too many failures: calls are refused at once (the stale fallback is returned, or CircuitOpenError is thrown)
//   HALF_OPEN  after the reset timeout: a few trial calls are let through; all succeed -> CLOSED, one fails -> OPEN again
//
//   const data = await withBreaker(env, 'gnews', () => callGNews(), { fallback: () => [] });
//
// State lives in KV (the CACHE namespace) so every request, and the cron Worker, sees the same circuit. KV is eventually consistent and has no
// atomic counters. Within one isolate the short read-decide-write step is serialised, so a burst of requests cannot overwrite each other's
// counts; ACROSS isolates a count can still be a call or two out. This is a safety valve, not an exact meter. Without KV (or if KV fails) the
// circuit still works within one isolate. Every state change is written to the audit log and to Analytics Engine.
import { audit } from './audit.js';
import { track } from './metrics.js';

export const DEFAULTS = { failureThreshold: 5, resetTimeoutMs: 60000, halfOpenMaxCalls: 3 };
const STATE_TTL_SECONDS = 3600; // a circuit nobody touched for an hour forgets itself

export class CircuitOpenError extends Error {
    constructor(name, retryAfterMs) {
        super('Service temporarily unavailable');
        this.name = 'CircuitOpenError';
        this.circuit = name;
        this.retryAfterMs = retryAfterMs;
        this.status = 503;
    }
}

/**
 * Whether an error should count against the service. A 4xx means the service answered and refused OUR request (a bad key, a used-up quota,
 * a malformed call): that is not an outage, and opening the circuit would not help. Timeouts (408), rate limits (429), 5xx and network
 * errors (no status) all count.
 */
export const defaultIsFailure = (e) => {
    const s = e && e.status;
    return !(Number.isFinite(s) && s >= 400 && s < 500 && s !== 408 && s !== 429);
};

const fresh = () => ({ state: 'closed', failures: 0, openedAt: 0, trial: 0, trialOk: 0 });
const memory = new Map(); // per isolate: used only when KV is not bound or is failing
const kvKey = (name) => `cb:${name}`;

// One short critical section at a time per circuit, per isolate. Never held while the protected call runs.
const chains = new Map();
function exclusive(name, fn) {
    const next = (chains.get(name) || Promise.resolve()).then(fn, fn);
    chains.set(name, next.catch(() => {}));
    return next;
}

async function load(env, name) {
    if (env.CACHE) {
        try {
            // KV is the truth when it answers. No entry means a closed circuit (it expired, or was never opened): this isolate's own
            // memory must not bring back a circuit the shared state has forgotten.
            const v = await env.CACHE.get(kvKey(name), 'json');
            return v && typeof v === 'object' ? { ...fresh(), ...v } : fresh();
        } catch { /* KV is failing: fall back to this isolate's own view */ }
    }
    return { ...fresh(), ...(memory.get(name) || {}) };
}

async function save(env, name, s) {
    memory.set(name, s);
    try { if (env.CACHE) await env.CACHE.put(kvKey(name), JSON.stringify(s), { expirationTtl: STATE_TTL_SECONDS }); } catch { /* the in-memory copy still holds */ }
}

async function transition(env, name, to, detail) {
    track(env, 'circuit', [name, to], [1]);
    await audit(env, { orgId: 'system', actor: 'circuit-breaker', action: `circuit.${to}`, target: name, detail });
}

/** The circuit's current state, for diagnostics: { state, failures, openedAt, ... }. */
export const circuitState = (env, name) => load(env, name);

/** Forgets a circuit: closes it. For tests and for an operator who knows the service is back. */
export async function resetCircuit(env, name) {
    memory.delete(name);
    try { if (env.CACHE) await env.CACHE.delete(kvKey(name)); } catch { /* ignore */ }
}

/**
 * Runs `fn` through the circuit called `name`. `options`: { fallback(err), config, isFailure(err), now() }.
 * While the circuit is open, `fallback` (if given) supplies the answer, otherwise CircuitOpenError is thrown. Errors from `fn` are rethrown.
 */
export async function withBreaker(env, name, fn, { fallback, config, isFailure = defaultIsFailure, now = Date.now } = {}) {
    const cfg = { ...DEFAULTS, ...config };
    const t = now();

    // Admission: may this call go through? (Also moves open -> half-open when the wait is over, and counts a trial call.)
    const verdict = await exclusive(name, async () => {
        let s = await load(env, name);
        if (s.state === 'open') {
            if (t - s.openedAt < cfg.resetTimeoutMs) return { refuse: true, openedAt: s.openedAt };
            s = { ...s, state: 'half_open', trial: 0, trialOk: 0 };
            await save(env, name, s);
            await transition(env, name, 'half_open', `testing after ${Math.round(cfg.resetTimeoutMs / 1000)}s`);
        }
        if (s.state === 'half_open') {
            if (s.trial >= cfg.halfOpenMaxCalls) return { refuse: true, openedAt: s.openedAt }; // enough trials are already running: wait for their verdict
            await save(env, name, { ...s, trial: s.trial + 1 });
        }
        return { refuse: false };
    });
    if (verdict.refuse) {
        const err = new CircuitOpenError(name, Math.max(0, verdict.openedAt + cfg.resetTimeoutMs - t));
        track(env, 'circuit', [name, 'refused'], [1]);
        if (fallback) return fallback(err);
        throw err;
    }

    let result;
    try {
        result = await fn();
    } catch (e) {
        if (!isFailure(e)) await exclusive(name, () => succeeded(env, name, cfg)); // the service answered; the request was the problem
        else await exclusive(name, () => failed(env, name, cfg, now()));
        throw e;
    }
    await exclusive(name, () => succeeded(env, name, cfg));
    return result;
}

/** A call failed in a way that counts against the service. */
async function failed(env, name, cfg, at) {
    const cur = await load(env, name);
    if (cur.state === 'half_open') {
        await save(env, name, { ...fresh(), state: 'open', failures: cur.failures + 1, openedAt: at });
        await transition(env, name, 'open', 'a trial call failed');
        return;
    }
    const failures = cur.failures + 1;
    if (failures >= cfg.failureThreshold) {
        await save(env, name, { ...fresh(), state: 'open', failures, openedAt: at });
        await transition(env, name, 'open', `${failures} failures in a row`);
    } else await save(env, name, { ...cur, failures });
}

/** A call went well (or the service at least answered): count it, and close the circuit when the trials are done. */
async function succeeded(env, name, cfg) {
    const cur = await load(env, name);
    if (cur.state === 'half_open') {
        const trialOk = cur.trialOk + 1;
        if (trialOk >= cfg.halfOpenMaxCalls) {
            await save(env, name, fresh());
            await transition(env, name, 'closed', `${trialOk} trial calls succeeded`);
        } else await save(env, name, { ...cur, trialOk });
    } else if (cur.state === 'closed' && cur.failures > 0) {
        await save(env, name, fresh()); // consecutive failures only: one success clears the count
    }
}
