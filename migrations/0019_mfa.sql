-- Two-step sign-in (TOTP authenticator apps) and named platform administrators.
-- The TOTP secret is stored encrypted (AES-GCM, key from the MFA_ENCRYPTION_KEY secret), never in plain text.
ALTER TABLE users ADD COLUMN totp_secret_enc TEXT;
ALTER TABLE users ADD COLUMN totp_enabled_at INTEGER;                      -- NULL until the person has proved their authenticator works
ALTER TABLE users ADD COLUMN totp_last_step INTEGER NOT NULL DEFAULT 0;    -- the last 30-second step accepted: a code cannot be replayed
-- Named platform administrators replace the shared admin passcode. Only takes effect for accounts that also have two-step sign-in on.
-- Grant with: UPDATE users SET platform_admin = 1 WHERE email = '...';   (see docs/RUNBOOK.md)
ALTER TABLE users ADD COLUMN platform_admin INTEGER NOT NULL DEFAULT 0;

-- One-time recovery codes for a lost authenticator. Only a hash is stored.
CREATE TABLE IF NOT EXISTS mfa_recovery (
  user_id TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  used_at INTEGER,
  PRIMARY KEY (user_id, code_hash)
);
