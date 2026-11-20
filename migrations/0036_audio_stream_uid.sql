-- The Cloudflare Stream id of a large video clip, kept so it can be played back privately. Null for clips without one.
ALTER TABLE audio_transcripts ADD COLUMN stream_uid TEXT;
