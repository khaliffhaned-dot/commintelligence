-- Fix feed URLs that 0022 seeded but which do not resolve to a working RSS feed
-- (checked 2026-11-19). Two outlets moved, three have no confirmed direct RSS.
-- Policy (see commit history): keep only confirmed direct RSS, no Google News guesses.

-- The Sun moved from thesundaily.my (dead) to thesun.my; collapse to its one working feed.
UPDATE feeds SET url = 'https://thesun.my/feed' WHERE id = 'sun-home';
DELETE FROM feeds WHERE id IN ('sun-local', 'sun-biz');

-- The Vibes: /feed is gone, /rss works.
UPDATE feeds SET url = 'https://www.thevibes.com/rss' WHERE id = 'vibes';

-- No working direct RSS found (their /rss returns an HTML page, not a feed): remove.
DELETE FROM feeds WHERE id IN ('edge', 'awani', 'sinar');
