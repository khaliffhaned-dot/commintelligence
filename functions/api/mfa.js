import { json } from '../_lib/intel.js';
import { auditAs } from '../_lib/audit.js';
import { allowAttempt, verifyPassword } from '../_lib/auth.js';
import { checkSecondFactor } from '../_lib/mfa.js';
import { encryptSecret, decryptSecret, mfaConfigured, newSecret, otpauthUri, newRecoveryCodes, hashRecovery, verifyTotp } from '../_lib/totp.js';

// Two-step sign-in for the signed-in person.
//   GET  /api/mfa                                    -> { available, enabled, recoveryCodesLeft }
//   POST /api/mfa { action: 'begin', password }       -> starts setup: { secret, otpauth } to put in an authenticator app
//   POST /api/mfa { action: 'confirm', code }         -> proves the app works, turns it on, returns 8 recovery codes (shown once)
//   POST /api/mfa { action: 'disable', password, code } -> turns it off (not allowed for platform administrators)

export async function onRequestGet({ env, data }) {
    const u = await env.DB.prepare('SELECT totp_enabled_at FROM users WHERE id = ?').bind(data.auth.user.id).first();
    const left = u && u.totp_enabled_at ? (await env.DB.prepare('SELECT COUNT(*) AS n FROM mfa_recovery WHERE user_id = ? AND used_at IS NULL').bind(data.auth.user.id).first()).n : 0;
    return json({ available: mfaConfigured(env), enabled: !!(u && u.totp_enabled_at), recoveryCodesLeft: left }, 200, { 'Cache-Control': 'no-store' });
}

export async function onRequestPost({ request, env, data }) {
    if (!mfaConfigured(env)) return json({ error: 'Two-step sign-in is not available yet. The site owner must set MFA_ENCRYPTION_KEY.' }, 503);
    let b;
    try { b = await request.json(); } catch { return json({ error: 'Body must be JSON.' }, 400); }
    const userId = data.auth.user.id;
    if (!(await allowAttempt(env, `mfa-manage:${userId}`, 10, 900))) return json({ error: 'Too many attempts. Wait 15 minutes and try again.' }, 429);
    const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first();
    const enabled = !!user.totp_enabled_at;

    if (b.action === 'begin') {
        if (enabled) return json({ error: 'Two-step sign-in is already on.' }, 400);
        if (!(await verifyPassword(String(b.password || ''), user, env))) return json({ error: 'Incorrect password.' }, 401);
        const secret = newSecret();
        await env.DB.prepare('UPDATE users SET totp_secret_enc = ?, totp_last_step = 0 WHERE id = ?').bind(await encryptSecret(env, secret), userId).run();
        return json({ secret, otpauth: otpauthUri(secret, user.email) }, 200, { 'Cache-Control': 'no-store' });
    }

    if (b.action === 'confirm') {
        if (enabled) return json({ error: 'Two-step sign-in is already on.' }, 400);
        if (!user.totp_secret_enc) return json({ error: 'Start setup first.' }, 400);
        let step = null;
        try { step = await verifyTotp(await decryptSecret(env, user.totp_secret_enc), b.code); } catch { /* falls through */ }
        if (step === null) return json({ error: 'That code is not right. Check the time on your phone and try the next code.' }, 400);
        const codes = newRecoveryCodes(8);
        const now = Math.floor(Date.now() / 1000);
        await env.DB.batch([
            env.DB.prepare('UPDATE users SET totp_enabled_at = ?, totp_last_step = ? WHERE id = ?').bind(now, step, userId),
            env.DB.prepare('DELETE FROM mfa_recovery WHERE user_id = ?').bind(userId),
            ...(await Promise.all(codes.map(async (c) => env.DB.prepare('INSERT INTO mfa_recovery (user_id, code_hash) VALUES (?, ?)').bind(userId, await hashRecovery(c))))),
        ]);
        await auditAs(env, data, request, 'mfa.enabled', userId);
        return json({ ok: true, recoveryCodes: codes }, 200, { 'Cache-Control': 'no-store' });
    }

    if (b.action === 'disable') {
        if (!enabled) return json({ error: 'Two-step sign-in is not on.' }, 400);
        if (user.platform_admin) return json({ error: 'Platform administrators must keep two-step sign-in on.' }, 403);
        if (!(await verifyPassword(String(b.password || ''), user, env))) return json({ error: 'Incorrect password.' }, 401);
        if (!(await checkSecondFactor(env, user, b.code)).ok) return json({ error: 'That code is not right.' }, 400);
        await env.DB.batch([
            env.DB.prepare('UPDATE users SET totp_secret_enc = NULL, totp_enabled_at = NULL, totp_last_step = 0 WHERE id = ?').bind(userId),
            env.DB.prepare('DELETE FROM mfa_recovery WHERE user_id = ?').bind(userId),
        ]);
        await auditAs(env, data, request, 'mfa.disabled', userId);
        return json({ ok: true });
    }
    return json({ error: 'Unknown action.' }, 400);
}
