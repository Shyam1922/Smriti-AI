"""File-backed SQLite for one persistent application instance.

Migrate once before serving. Run each short synchronous transaction in one
worker thread. Never hold a connection across an await or provider request.
"""
import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path

_APP_ID = 0x534D5254  # SMRT
_DIRECTORY = Path(__file__).resolve().parents[2] / "migrations"
_MIGRATIONS = (_DIRECTORY / "001_initial.sql", _DIRECTORY / "002_usage.sql", _DIRECTORY / "003_voice_requests.sql",
               _DIRECTORY / "004_chapters.sql", _DIRECTORY / "005_missed.sql")


class SchemaError(RuntimeError):
    """The file cannot safely be used with this version of Smriti."""


@contextmanager
def _open(path: Path, *, create: bool, write: bool) -> Iterator[sqlite3.Connection]:
    mode = "rwc" if create else "rw" if write else "ro"
    uri = f"{path.resolve().as_uri()}?mode={mode}"
    with closing(sqlite3.connect(uri, uri=True, autocommit=True, timeout=1.0)) as db:
        db.row_factory = sqlite3.Row
        # SQLite's table rebuild procedure needs FK enforcement off before BEGIN.
        # Only the migration connection may rebuild. Check every FK before commit.
        db.execute("PRAGMA foreign_keys = OFF" if create else "PRAGMA foreign_keys = ON")
        if db.execute("PRAGMA foreign_keys").fetchone()[0] != int(not create):
            raise SchemaError("Foreign key enforcement required")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        try:
            yield db
            db.execute("COMMIT")
        except BaseException:
            if db.in_transaction:
                db.execute("ROLLBACK")
            raise


def _version(db: sqlite3.Connection) -> int:
    app = db.execute("PRAGMA application_id").fetchone()[0]
    version = db.execute("PRAGMA user_version").fetchone()[0]
    if app == version == 0 and not db.execute("SELECT 1 FROM sqlite_schema LIMIT 1").fetchone():
        return 0
    if app != _APP_ID or not 1 <= version <= len(_MIGRATIONS):
        raise SchemaError("Unrecognized database or unsupported schema version")
    return version


def _apply(db: sqlite3.Connection, path: Path) -> None:
    # Keep DDL and version changes inside the same transaction, including triggers.
    statement = ""
    for line in path.read_text(encoding="utf-8").splitlines(keepends=True):
        statement += line
        if sqlite3.complete_statement(statement):
            db.execute(statement)
            statement = ""
    if statement.strip():
        raise SchemaError("Incomplete migration statement")


def migrate(path: Path) -> None:
    """Initialize an empty file or apply outstanding ordered migrations atomically."""
    with _open(path, create=True, write=True) as db:
        version = _version(db)
        for index in range(version, len(_MIGRATIONS)):
            _apply(db, _MIGRATIONS[index])
            # PRAGMA accepts literal integers only. Both values come from this module.
            db.execute(f"PRAGMA application_id = {_APP_ID}")
            db.execute(f"PRAGMA user_version = {index + 1}")
        if db.execute("PRAGMA foreign_key_check").fetchone():
            raise SchemaError("Inconsistent foreign keys")


@contextmanager
def transaction(path: Path, *, write: bool = False) -> Iterator[sqlite3.Connection]:
    """Read a consistent snapshot by default. Writers acquire the lock up front."""
    with _open(path, create=False, write=write) as db:
        if _version(db) != len(_MIGRATIONS):
            raise SchemaError("Run migrations before opening the database")
        yield db
