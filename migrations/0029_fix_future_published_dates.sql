-- Berita Harian and Harian Metro publish Malaysian local time (UTC+8) in their RSS dates but label it as UTC, so their articles were stored up to
-- 8 hours in the future. They sorted to the top of "Latest headlines", all showed "just now", and they inflated the last-24-hours counts.
-- Ingestion now corrects this (see correctPublished in functions/_lib/intel.js); this repairs what is already stored.
-- Safe to run more than once: after the first run no row matches either condition.
-- Rows whose date is in the future and becomes sensible after taking off 8 hours get the 8 hours taken off.
UPDATE items SET published_at = published_at - 28800 WHERE published_at > fetched_at + 300 AND published_at - 28800 <= fetched_at + 300;
-- Any other row still dated in the future is set to the time it was collected.
UPDATE items SET published_at = fetched_at WHERE published_at > fetched_at + 300;
