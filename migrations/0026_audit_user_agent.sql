-- The browser or program behind an audited action (trimmed to 200 characters). Helps tell a person's own device from something else when
-- an entry is questioned. Network addresses were already stored masked; this adds no new identifier of the person.
ALTER TABLE audit_log ADD COLUMN user_agent TEXT;
