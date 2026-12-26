-- No recordings, transcripts, answers or playback bytes. Retain the receipt
-- for a successful named action even after the short memory cache expires.
CREATE TABLE voice_requests (
    session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
    action TEXT NOT NULL,
    fingerprint BLOB NOT NULL,
    token TEXT NOT NULL,
    pending_until INTEGER,
    finished_at INTEGER,
    CHECK ((pending_until IS NULL) <> (finished_at IS NULL)),
    PRIMARY KEY (session_id, action)
) STRICT;
