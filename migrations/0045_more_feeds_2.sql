-- Four more sources. Each address answered with a real feed, with items from the last few days, when tested on 2026-12-02.
-- INSERT OR IGNORE, so re-running is safe and an address that is already listed is skipped.
INSERT OR IGNORE INTO feeds (id, name, url, lang, active, created_at) VALUES
('technave', 'TechNave', 'https://www.technave.com/feed', 'en', 1, strftime('%s','now')),
('moneycompass', 'Money Compass', 'https://www.moneycompass.com.my/feed', 'en', 1, strftime('%s','now')),
('thecoverage', 'The Coverage', 'https://www.thecoverage.my/feed', 'en', 1, strftime('%s','now')),
('vulcanpost', 'Vulcan Post', 'https://vulcanpost.com/feed', 'en', 1, strftime('%s','now'));
