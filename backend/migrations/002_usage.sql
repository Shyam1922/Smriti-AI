-- One current IST day per guest and one anonymous aggregate for this database.
-- Removing a guest must not give back already dispatched requests.
CREATE TABLE session_usage (
    session_id TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,
    day INTEGER NOT NULL,
    requests INTEGER NOT NULL CHECK (requests > 0)
) STRICT;

CREATE TABLE app_usage (
    singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
    day INTEGER NOT NULL,
    requests INTEGER NOT NULL CHECK (requests > 0)
) STRICT;
