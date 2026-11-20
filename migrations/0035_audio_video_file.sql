-- The original video of a video clip, kept so it can be played back next to the transcript. Null for audio clips and for videos too large to keep.
ALTER TABLE audio_transcripts ADD COLUMN video_key TEXT;
