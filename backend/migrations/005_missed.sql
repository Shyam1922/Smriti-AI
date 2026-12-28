-- One session-specific result or temporary dispatch lease per exact ordered list.
CREATE TABLE missed_summaries (
    session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
    book_id TEXT NOT NULL REFERENCES books ON DELETE CASCADE,
    language TEXT NOT NULL,
    list_digest BLOB NOT NULL,
    summary TEXT,
    token TEXT,
    lease INTEGER,
    PRIMARY KEY(session_id, book_id, language, list_digest),
    CHECK ((summary IS NULL AND token IS NOT NULL AND lease IS NOT NULL)
        OR (summary IS NOT NULL AND token IS NULL AND lease IS NULL))
) STRICT;
CREATE INDEX missed_by_book ON missed_summaries(book_id);
