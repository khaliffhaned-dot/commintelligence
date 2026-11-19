-- A client name is unique per organisation, ignoring upper and lower case. The API already checks this, but two people adding the
-- same client at the same moment could both pass the check. The database now decides.
-- (Production had no clients and no duplicate names when this was written. If duplicates ever exist, this statement fails loudly rather than hiding them.)
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_org_name ON clients (org_id, lower(name));
