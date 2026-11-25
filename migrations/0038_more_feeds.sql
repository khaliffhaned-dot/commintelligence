-- More Malaysian sources. Each address answered with a real feed when tested on 2026-11-25.
-- INSERT OR IGNORE, so re-running is safe and an address that is already listed is skipped.
INSERT OR IGNORE INTO feeds (id, name, url, lang, active, created_at) VALUES
('rakyatpost', 'The Rakyat Post', 'https://www.therakyatpost.com/feed/', 'en', 1, strftime('%s','now')),
('mk-bm', 'Malaysiakini BM', 'https://www.malaysiakini.com/rss/my/news.rss', 'ms', 1, strftime('%s','now')),
('codeblue', 'CodeBlue', 'https://codeblue.galencentre.org/feed/', 'en', 1, strftime('%s','now')),
('dayakdaily', 'Dayak Daily', 'https://dayakdaily.com/feed/', 'en', 1, strftime('%s','now')),
('sarawaktribune', 'Sarawak Tribune', 'https://www.sarawaktribune.com/feed/', 'en', 1, strftime('%s','now')),
('dna', 'Digital News Asia', 'https://www.digitalnewsasia.com/rss.xml', 'en', 1, strftime('%s','now'));
