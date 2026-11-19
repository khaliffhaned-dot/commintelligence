// Second-factor checking shared by sign-in, enrolment and disabling.
import { decryptSecret, verifyTotp, hashRecovery } from './totp.js';

const looksLikeRecovery = (c) => /^[a-f0-9]{5}-?[a-f0-9]{5}$/i.test(String(c || '').trim());

/**
 * Checks a code from an authenticator app, or a one-time recovery code. Atomic: a TOTP step or recovery code can be used once.
 * `user` is a full users row. Returns { ok, method: 'totp' | 'recovery' | null }.
 */
export async function checkSecondFactor(env, user, code) {
    if (!user || !user.totp_secret_enc) return { ok: false, method: null };
    if (looksLikeRecovery(code)) {
        const now = Math.floor(Date.now() / 1000);
        const r = await env.DB.prepare('UPDATE mfa_recovery SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL')
            .bind(now, user.id, await hashRecovery(code)).run();
        return r.meta && r.meta.changes === 1 ? { ok: true, method: 'recovery' } : { ok: false, method: null };
    }
    let secret;
    try { secret = await decryptSecret(env, user.totp_secret_enc); } catch (e) { console.error('mfa secret could not be decrypted (is MFA_ENCRYPTION_KEY unchanged?)'); return { ok: false, method: null }; }
    const step = await verifyTotp(secret, code, { lastStep: user.totp_last_step || 0 });
    if (step === null) return { ok: false, method: null };
    const r = await env.DB.prepare('UPDATE users SET totp_last_step = ? WHERE id = ? AND totp_last_step < ?').bind(step, user.id, step).run();
    return r.meta && r.meta.changes === 1 ? { ok: true, method: 'totp' } : { ok: false, method: null };
}
