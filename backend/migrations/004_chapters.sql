-- Preserve the stable question IDs referenced by reviews, attempts and challenges.
CREATE TABLE questions_v4 (
    question_id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    page INTEGER NOT NULL,
    question TEXT NOT NULL,
    language TEXT NOT NULL,
    current INTEGER NOT NULL DEFAULT 1 CHECK (current IN (0,1)),
    FOREIGN KEY (book_id,page) REFERENCES pages
) STRICT;
INSERT INTO questions_v4 SELECT *,1 FROM questions;
DROP TABLE questions;
ALTER TABLE questions_v4 RENAME TO questions;
CREATE UNIQUE INDEX current_question ON questions(book_id,page) WHERE current=1;

CREATE TABLE chapter_settings (
    session_id TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,
    allowed INTEGER CHECK (allowed IN (0,1)),
    revision INTEGER NOT NULL DEFAULT 0,
    text_revision INTEGER NOT NULL DEFAULT 0,
    speech_revision INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TRIGGER permission_versions AFTER UPDATE OF text_assessment,speech ON sessions
BEGIN
    INSERT OR IGNORE INTO chapter_settings(session_id) VALUES (NEW.session_id);
    UPDATE chapter_settings SET text_revision=text_revision+(NEW.text_assessment IS NOT OLD.text_assessment),
        speech_revision=speech_revision+(NEW.speech IS NOT OLD.speech) WHERE session_id=NEW.session_id;
END;

CREATE TABLE private_books (
    book_id TEXT PRIMARY KEY REFERENCES books,
    session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE
) STRICT;
CREATE INDEX owned_books ON private_books(session_id);
CREATE TABLE page_segments (
    book_id TEXT NOT NULL REFERENCES private_books ON DELETE CASCADE,
    page INTEGER NOT NULL,
    ends TEXT NOT NULL CHECK(json_valid(ends)),
    PRIMARY KEY(book_id,page),
    FOREIGN KEY(book_id,page) REFERENCES pages ON DELETE CASCADE
) STRICT;
CREATE TABLE generated_questions (
    question_id TEXT PRIMARY KEY REFERENCES questions ON DELETE CASCADE,
    details TEXT NOT NULL CHECK(json_valid(details)),
    binding BLOB NOT NULL
) STRICT;
CREATE TABLE last_used (
    sequence INTEGER PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
    book_id TEXT NOT NULL REFERENCES books ON DELETE CASCADE,
    UNIQUE(session_id,book_id)
) STRICT;
CREATE TABLE challenge_order (
    sequence INTEGER PRIMARY KEY,
    challenge_id TEXT NOT NULL UNIQUE REFERENCES challenges ON DELETE CASCADE
) STRICT;
INSERT INTO challenge_order(challenge_id) SELECT challenge_id FROM challenges ORDER BY rowid;
CREATE TABLE chapter_actions (
    session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
    activity_id TEXT NOT NULL,
    digest BLOB,
    book_id TEXT,
    page INTEGER,
    token TEXT,
    lease INTEGER,
    dispatched INTEGER NOT NULL DEFAULT 0,
    result TEXT,
    error TEXT,
    delay INTEGER,
    PRIMARY KEY(session_id,activity_id)
) STRICT;
CREATE UNIQUE INDEX page_claim ON chapter_actions(session_id,book_id,page) WHERE token IS NOT NULL;
ALTER TABLE voice_requests ADD COLUMN book_id TEXT REFERENCES books ON DELETE CASCADE;

-- Remove learning records before their parents. Submission/attempt cycles use deferred FKs.
CREATE TRIGGER purge_chapter AFTER DELETE ON private_books
BEGIN
    DELETE FROM challenges WHERE question_id IN (SELECT question_id FROM questions WHERE book_id=OLD.book_id);
    DELETE FROM required_ideas WHERE question_id IN (SELECT question_id FROM questions WHERE book_id=OLD.book_id);
    DELETE FROM questions WHERE book_id=OLD.book_id;
    DELETE FROM bookmarks WHERE book_id=OLD.book_id;
    DELETE FROM pages WHERE book_id=OLD.book_id;
    UPDATE chapter_actions SET digest=NULL,book_id=NULL,page=NULL,token=NULL,lease=NULL,
        result=NULL,error=NULL,delay=NULL,dispatched=0 WHERE book_id=OLD.book_id;
    DELETE FROM books WHERE book_id=OLD.book_id;
END;
