-- The visual analysis of a video clip: what its still frames show, risk checks per frame and overall (JSON, see functions/_lib/video-visual.js).
ALTER TABLE audio_transcripts ADD COLUMN visual TEXT;
