-- A watchlist per client: what to look for in coverage (brand names and aliases), what to ignore, and which competitors to
-- compare against. Stored as JSON: { "include": [...], "exclude": [...], "competitors": [{ "name": "...", "terms": [...] }] }.
-- Matching runs over the coverage already stored, so a new watchlist shows results straight away.
ALTER TABLE clients ADD COLUMN watchlist TEXT;
