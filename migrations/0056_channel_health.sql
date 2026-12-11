-- How each live source channel (for now, public Telegram channels) answered the last time it was read, so a dead or private channel is visible.
CREATE TABLE IF NOT EXISTS channel_health (
  source TEXT NOT NULL,                    -- telegram
  handle TEXT NOT NULL,
  last_run INTEGER NOT NULL,               -- unix seconds of the last attempt
  last_ok INTEGER,                         -- unix seconds of the last attempt that got a readable page
  last_http INTEGER,                       -- HTTP status of the last attempt (null if the request never got an answer)
  messages INTEGER NOT NULL DEFAULT 0,     -- messages found on the page (text or not)
  with_text INTEGER NOT NULL DEFAULT 0,    -- of those, how many had text we can store
  matched INTEGER NOT NULL DEFAULT 0,      -- of those, how many mention a watched client or term
  newest_post_at INTEGER,                  -- when the newest message on the page was written
  last_error TEXT,                         -- the last error, shortened
  failures INTEGER NOT NULL DEFAULT 0,     -- attempts in a row that failed
  PRIMARY KEY (source, handle)
);
