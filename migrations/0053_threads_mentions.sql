-- Threads mentions share the Facebook Page tables: a connected Threads profile is a row in fb_pages with platform = 'threads'
-- (page_id holds the Threads user ID, token_enc the encrypted long-lived Threads access token), and its mentions are rows in
-- fb_mentions with the same platform. Existing rows are Facebook.
ALTER TABLE fb_pages ADD COLUMN platform TEXT NOT NULL DEFAULT 'facebook';
ALTER TABLE fb_mentions ADD COLUMN platform TEXT NOT NULL DEFAULT 'facebook';
