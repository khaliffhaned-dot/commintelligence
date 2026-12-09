-- More Chinese and Tamil sources. Each address answered with a real feed, with items from the last day, when tested on 2026-12-04.
-- Left out on purpose: Sin Chew, Guang Ming Daily, Nanyang Siang Pau, Kwong Wah and China Press answer automated requests with a refusal
-- (HTTP 403), so they are not read; the platform does not work around an outlet's block.
-- INSERT OR IGNORE, so re-running is safe and an address that is already listed is skipped.
INSERT OR IGNORE INTO feeds (id, name, url, lang, active, created_at) VALUES
('oriental-nation', '东方日报 Oriental Daily (国内)', 'https://www.orientaldaily.com.my/feeds/rss/nation', 'zh', 1, strftime('%s','now')),
('oriental-local', '东方日报 Oriental Daily (地方)', 'https://www.orientaldaily.com.my/feeds/rss/local', 'zh', 1, strftime('%s','now')),
('oriental-business', '东方日报 Oriental Daily (财经)', 'https://www.orientaldaily.com.my/feeds/rss/business', 'zh', 1, strftime('%s','now')),
('vanakkam', 'Vanakkam Malaysia', 'https://vanakkammalaysia.com.my/feed/', 'ta', 1, strftime('%s','now'));
