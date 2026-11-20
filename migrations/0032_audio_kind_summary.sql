-- Video clips are analysed through their audio track, so they share the audio tables. A clip also gets a short summary and topics.
ALTER TABLE audio_transcripts ADD COLUMN kind TEXT NOT NULL DEFAULT 'audio';   -- audio | video
ALTER TABLE audio_transcripts ADD COLUMN summary TEXT;
ALTER TABLE audio_transcripts ADD COLUMN topics TEXT NOT NULL DEFAULT '[]';    -- JSON array of short topic names
