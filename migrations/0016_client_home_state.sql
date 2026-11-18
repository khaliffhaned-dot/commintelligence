-- A client's home state or federal territory (names as in functions/_lib/states.js). NULL = no particular state.
-- Used to default the Signal feed and highlight the NusaPulse map to where the client mainly operates.
ALTER TABLE clients ADD COLUMN home_state TEXT;
