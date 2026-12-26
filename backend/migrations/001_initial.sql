-- v0.3. Times are signed UTC microseconds since the Unix epoch.
-- Shared edition content is provisioned separately, never from HTTP fixtures.
CREATE TABLE books (
    book_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    language TEXT NOT NULL,
    total_pages INTEGER NOT NULL CHECK (total_pages > 0)
) STRICT;

CREATE TABLE pages (
    book_id TEXT NOT NULL REFERENCES books,
    page INTEGER NOT NULL CHECK (page > 0),
    text TEXT NOT NULL,
    PRIMARY KEY (book_id, page)
) STRICT;

CREATE TRIGGER page_in_book BEFORE INSERT ON pages
WHEN NEW.page > (SELECT total_pages FROM books WHERE book_id = NEW.book_id)
BEGIN
    SELECT RAISE(ABORT, 'page outside book');
END;

CREATE TRIGGER immutable_page BEFORE UPDATE ON pages
BEGIN
    SELECT RAISE(ABORT, 'create a new edition');
END;

CREATE TABLE questions (
    question_id TEXT PRIMARY KEY,
    book_id TEXT NOT NULL,
    page INTEGER NOT NULL,
    question TEXT NOT NULL,
    language TEXT NOT NULL,
    UNIQUE (book_id, page),
    FOREIGN KEY (book_id, page) REFERENCES pages
) STRICT;

-- Offsets are Unicode code points. The evidence service checks grapheme boundaries.
CREATE TABLE required_ideas (
    question_id TEXT NOT NULL REFERENCES questions,
    idea_id TEXT NOT NULL,
    criterion TEXT NOT NULL,
    start_offset INTEGER NOT NULL CHECK (start_offset >= 0),
    end_offset INTEGER NOT NULL CHECK (end_offset > start_offset),
    excerpt TEXT NOT NULL,
    PRIMARY KEY (question_id, idea_id),
    UNIQUE (question_id, start_offset)
) STRICT;

CREATE TABLE sessions (
    session_id TEXT PRIMARY KEY,
    token_digest BLOB NOT NULL UNIQUE CHECK (length(token_digest) > 0),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
    text_assessment INTEGER CHECK (text_assessment IN (0, 1)),
    speech INTEGER CHECK (speech IN (0, 1)),
    CHECK ((text_assessment IS NULL) = (speech IS NULL))
) STRICT;

CREATE INDEX sessions_expiry ON sessions (expires_at);

CREATE TABLE activity_ids (
    session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
    activity_id TEXT NOT NULL CHECK (
        length(activity_id) BETWEEN 1 AND 64 AND instr(activity_id, char(0)) = 0
        AND activity_id NOT GLOB '*[^a-zA-Z0-9_-]*'
    ),
    PRIMARY KEY (session_id, activity_id)
) STRICT;

CREATE TABLE bookmarks (
    session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
    book_id TEXT NOT NULL,
    page INTEGER NOT NULL,
    PRIMARY KEY (session_id, book_id),
    FOREIGN KEY (book_id, page) REFERENCES pages
) STRICT;

CREATE TABLE challenges (
    challenge_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions ON DELETE CASCADE,
    question_id TEXT NOT NULL REFERENCES questions,
    review_of TEXT,
    source_viewed INTEGER NOT NULL DEFAULT 0 CHECK (source_viewed IN (0, 1)),
    closed INTEGER NOT NULL DEFAULT 0 CHECK (closed IN (0, 1)),
    CHECK (review_of IS NULL OR review_of <> challenge_id),
    UNIQUE (session_id, question_id, challenge_id),
    FOREIGN KEY (session_id, question_id, review_of)
        REFERENCES challenges (session_id, question_id, challenge_id)
) STRICT;

CREATE UNIQUE INDEX one_open_challenge ON challenges (session_id, question_id) WHERE closed = 0;

CREATE TRIGGER monotonic_challenge BEFORE UPDATE ON challenges
WHEN NEW.source_viewed < OLD.source_viewed OR NEW.closed < OLD.closed
BEGIN
    SELECT RAISE(ABORT, 'challenge state cannot go backwards');
END;

-- Keep the exact original input even after a failed call. A retry changes only the lease.
CREATE TABLE submissions (
    session_id TEXT NOT NULL,
    request_id TEXT NOT NULL CHECK (
        length(request_id) BETWEEN 1 AND 64 AND instr(request_id, char(0)) = 0
        AND request_id NOT GLOB '*[^a-zA-Z0-9_-]*'
    ),
    question_id TEXT NOT NULL,
    challenge_id TEXT NOT NULL,
    answer TEXT NOT NULL,
    source_viewed INTEGER NOT NULL CHECK (source_viewed IN (0, 1)),
    feedback_language TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('pending', 'saved', 'failed')),
    claim_token TEXT,
    claim_until INTEGER,
    -- A saved request must have exactly one matching attempt by commit time.
    saved_request TEXT GENERATED ALWAYS AS (CASE WHEN state = 'saved' THEN request_id END) STORED,
    CHECK ((state = 'pending') = (claim_token IS NOT NULL)),
    CHECK ((state = 'pending') = (claim_until IS NOT NULL)),
    PRIMARY KEY (session_id, request_id),
    UNIQUE (session_id, request_id, question_id, challenge_id),
    FOREIGN KEY (session_id, saved_request) REFERENCES attempts (session_id, request_id)
        DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (session_id, question_id, challenge_id)
        REFERENCES challenges (session_id, question_id, challenge_id) ON DELETE CASCADE
) STRICT;

CREATE UNIQUE INDEX one_pending_grade ON submissions (session_id, question_id) WHERE state = 'pending';
CREATE INDEX submissions_by_challenge ON submissions (session_id, question_id, challenge_id);
CREATE INDEX submissions_by_saved_request ON submissions (session_id, saved_request);

CREATE TRIGGER keep_request_binding BEFORE UPDATE ON submissions
WHEN OLD.state = 'saved' OR NEW.session_id <> OLD.session_id OR NEW.request_id <> OLD.request_id
    OR NEW.question_id <> OLD.question_id OR NEW.challenge_id <> OLD.challenge_id
    OR NEW.answer <> OLD.answer OR NEW.source_viewed <> OLD.source_viewed
    OR NEW.feedback_language <> OLD.feedback_language
BEGIN
    SELECT RAISE(ABORT, 'submission binding is fixed');
END;

CREATE TABLE attempts (
    attempt_id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    challenge_id TEXT NOT NULL,
    assisted INTEGER NOT NULL CHECK (assisted IN (0, 1)),
    assessed_at INTEGER NOT NULL,
    result TEXT NOT NULL CHECK (result IN ('complete', 'partial', 'uncertain')),
    feedback_json TEXT NOT NULL CHECK (json_valid(feedback_json) AND json_type(feedback_json) = 'object'),
    UNIQUE (session_id, request_id),
    UNIQUE (session_id, question_id, attempt_id),
    FOREIGN KEY (session_id, request_id, question_id, challenge_id)
        REFERENCES submissions (session_id, request_id, question_id, challenge_id) ON DELETE CASCADE
) STRICT;

-- The service must first finalize its own unexpired claim in the same transaction.
CREATE TRIGGER require_saved_submission BEFORE INSERT ON attempts
WHEN (SELECT state FROM submissions WHERE session_id = NEW.session_id AND request_id = NEW.request_id) <> 'saved'
BEGIN
    SELECT RAISE(ABORT, 'submission has not been finalized');
END;

CREATE TRIGGER immutable_attempt BEFORE UPDATE ON attempts
BEGIN
    SELECT RAISE(ABORT, 'saved feedback cannot change');
END;

-- Keep the latest attempt even if uncertainty leaves the question without a due date.
CREATE TABLE reviews (
    session_id TEXT NOT NULL,
    question_id TEXT NOT NULL,
    attempt_id TEXT NOT NULL,
    due_at INTEGER,
    PRIMARY KEY (session_id, question_id),
    FOREIGN KEY (session_id, question_id, attempt_id)
        REFERENCES attempts (session_id, question_id, attempt_id) ON DELETE CASCADE
) STRICT;

CREATE INDEX due_by_session ON reviews (session_id, due_at) WHERE due_at IS NOT NULL;

CREATE TRIGGER review_insert_limit BEFORE INSERT ON reviews
WHEN NEW.due_at > (SELECT expires_at FROM sessions WHERE session_id = NEW.session_id)
BEGIN
    SELECT RAISE(ABORT, 'review after expiry');
END;

CREATE TRIGGER review_update_limit BEFORE UPDATE ON reviews
WHEN NEW.due_at > (SELECT expires_at FROM sessions WHERE session_id = NEW.session_id)
BEGIN
    SELECT RAISE(ABORT, 'review after expiry');
END;

CREATE TRIGGER session_expiry_limit BEFORE UPDATE OF expires_at ON sessions
WHEN EXISTS (SELECT 1 FROM reviews WHERE session_id = NEW.session_id AND due_at > NEW.expires_at)
BEGIN
    SELECT RAISE(ABORT, 'review after expiry');
END;
