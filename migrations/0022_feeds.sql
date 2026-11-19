-- Feed management for Malaysian communications intelligence.
-- Moves the previously hardcoded FEEDS list into D1 so operators can enable/disable sources,
-- add new outlets (English, Malay, Chinese, Tamil, specialist) and see health without a deploy.
-- Puller updates last_ts / last_ok / last_items / last_error on every run.

CREATE TABLE IF NOT EXISTS feeds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  lang TEXT,                    -- en | ms | zh | ta | mixed
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_ts INTEGER,
  last_ok INTEGER,
  last_items INTEGER,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_feeds_active ON feeds(active);

-- Seed the verified feeds that were previously hardcoded (cleaned list as of 2026-11-19).
-- INSERT OR IGNORE so re-running is safe.
INSERT OR IGNORE INTO feeds (id, name, url, lang, active, created_at) VALUES
('fmt-main', 'Free Malaysia Today', 'https://www.freemalaysiatoday.com/feed', 'en', 1, strftime('%s','now')),
('fmt-nation', 'Free Malaysia Today', 'https://www.freemalaysiatoday.com/category/nation/feed', 'en', 1, strftime('%s','now')),
('fmt-business', 'Free Malaysia Today', 'https://www.freemalaysiatoday.com/category/business/feed', 'en', 1, strftime('%s','now')),
('fmt-highlight', 'Free Malaysia Today', 'https://www.freemalaysiatoday.com/category/highlight/feed', 'en', 1, strftime('%s','now')),
('nst', 'New Straits Times', 'https://www.nst.com.my/feed', 'en', 1, strftime('%s','now')),
('mk-en', 'Malaysiakini', 'https://www.malaysiakini.com/rss/en/news.rss', 'en', 1, strftime('%s','now')),
('mm-money', 'Malay Mail', 'https://www.malaymail.com/feed/rss/money', 'en', 1, strftime('%s','now')),
('mm-my', 'Malay Mail', 'https://www.malaymail.com/feed/rss/malaysia', 'en', 1, strftime('%s','now')),
('tmr', 'The Malaysian Reserve', 'https://themalaysianreserve.com/feed/', 'en', 1, strftime('%s','now')),
('bt', 'Business Today', 'https://www.businesstoday.com.my/feed/', 'en', 1, strftime('%s','now')),
('focus', 'Focus Malaysia', 'https://focusmalaysia.my/feed/', 'en', 1, strftime('%s','now')),
('mnow', 'Malaysia Now', 'https://www.malaysianow.com/feed', 'en', 1, strftime('%s','now')),
('codeblue', 'CodeBlue', 'https://codeblue.galencentre.org/feed/', 'en', 1, strftime('%s','now')),
('borneopost', 'The Borneo Post', 'https://www.theborneopost.com/feed/', 'en', 1, strftime('%s','now')),
('sun-home', 'The Sun', 'https://www.thesundaily.my/rss/home', 'en', 1, strftime('%s','now')),
('sun-local', 'The Sun', 'https://www.thesundaily.my/rss/local', 'en', 1, strftime('%s','now')),
('sun-biz', 'The Sun', 'https://www.thesundaily.my/rss/business', 'en', 1, strftime('%s','now')),
('bernama', 'Bernama', 'https://www.bernama.com/en/rssfeed.php', 'en', 1, strftime('%s','now')),
('edge', 'The Edge Malaysia', 'https://www.theedgemalaysia.com/feed', 'en', 1, strftime('%s','now')),
('vibes', 'The Vibes', 'https://www.thevibes.com/feed', 'en', 1, strftime('%s','now')),
('dna', 'Digital News Asia', 'https://www.digitalnewsasia.com/rss.xml', 'en', 1, strftime('%s','now')),
('imoney', 'iMoney', 'https://www.imoney.my/articles/feed', 'en', 1, strftime('%s','now')),
('sarawak-trib', 'Sarawak Tribune', 'https://www.sarawaktribune.com/feed/', 'en', 1, strftime('%s','now')),
('mk-zh', 'Malaysiakini 中文', 'https://www.malaysiakini.com/rss/zh/news.rss', 'zh', 1, strftime('%s','now')),
('makkal', 'Makkal Osai', 'https://makkalosai.com.my/feed/', 'ta', 1, strftime('%s','now')),
('hmetro', 'Harian Metro', 'https://www.hmetro.com.my/feed', 'ms', 1, strftime('%s','now')),
('bh', 'Berita Harian', 'https://www.bharian.com.my/feed', 'ms', 1, strftime('%s','now')),
('utusan', 'Utusan Malaysia', 'https://www.utusan.com.my/feed/', 'ms', 1, strftime('%s','now')),
('kosmo', 'Kosmo!', 'https://www.kosmo.com.my/feed/', 'ms', 1, strftime('%s','now')),
('sinar', 'Sinar Harian', 'https://www.sinarharian.com.my/feed', 'ms', 1, strftime('%s','now')),
('awani', 'Astro Awani', 'https://www.astroawani.com/feed', 'ms', 1, strftime('%s','now')),
('soya', 'SoyaCincau', 'https://www.soyacincau.com/feed/', 'en', 1, strftime('%s','now')),
('lowyat', 'Lowyat.NET', 'https://www.lowyat.net/feed/', 'en', 1, strftime('%s','now')),
('paultan', 'Paul Tan', 'https://paultan.org/feed/', 'en', 1, strftime('%s','now')),
('amanz', 'Amanz', 'https://cms.amanz.my/feed/', 'ms', 1, strftime('%s','now'));
