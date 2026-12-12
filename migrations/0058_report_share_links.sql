-- A recoverable copy of a report link, so the owner can copy it again from the app.
-- report_shares keeps only the SHA-256 of the token (the link itself is a bearer secret). This column stores the token
-- encrypted with the app's own at-rest helper (AES-GCM, function/_lib/totp.js encryptSecret, keyed by MFA_ENCRYPTION_KEY),
-- the same store used for MFA secrets and Facebook page tokens. /r/<token> keeps checking the hash as before; this copy
-- only fills in the link for the owner. A row with no copy (a link made before this migration, or no encryption key set)
-- stays shown-once: it can be listed and revoked, but the owner cannot read the link back.
ALTER TABLE report_shares ADD COLUMN url_enc TEXT;
