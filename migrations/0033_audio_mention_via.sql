-- Where a mention came from: heard in the speech, or seen on screen (text or a logo in a video frame).
ALTER TABLE audio_mentions ADD COLUMN via TEXT NOT NULL DEFAULT 'speech';   -- speech | screen
