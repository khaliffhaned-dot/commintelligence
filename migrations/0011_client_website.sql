-- Each client has a website. It is entered at onboarding and used to detect the client's industry. Stored as a normalised
-- https/http address without query or fragment. A website can belong to one client per organisation.
ALTER TABLE clients ADD COLUMN website TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_org_website ON clients (org_id, website) WHERE website IS NOT NULL;
