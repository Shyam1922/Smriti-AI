"""Offline database tests. Every database lives in a fresh temporary directory."""
import sqlite3
from contextlib import closing
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor

import pytest

from backend.app.database import sqlite
from backend.app.database.sqlite import SchemaError, migrate, transaction


@pytest.fixture
def path(tmp_path):
    file = tmp_path / "test #1 हिन्दी.sqlite"
    migrate(file)
    return file


def test_empty_schema_idempotent_and_durable(path):
    with transaction(path, write=True) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0] == 5
        assert db.execute("SELECT count(*) FROM books").fetchone()[0] == 0
        db.execute("INSERT INTO books VALUES (?, ?, ?, ?)", ("b", "Reader's book", "en", 2))
    with pytest.raises(sqlite3.ProgrammingError):
        db.execute("SELECT 1")
    migrate(path)
    with transaction(path) as db:
        assert db.execute("PRAGMA foreign_keys").fetchone()[0] == 1
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert db.execute("SELECT * FROM books").fetchone()["title"] == "Reader's book"
        with pytest.raises(sqlite3.OperationalError, match="readonly"):
            db.execute("DELETE FROM books")


def test_transaction_does_not_initialize_missing_file(tmp_path):
    file = tmp_path / "absent.sqlite"
    with pytest.raises(sqlite3.OperationalError), transaction(file, write=True):
        pass
    assert not file.exists()


def test_refuses_other_database(tmp_path):
    file = tmp_path / "other.sqlite"
    with closing(sqlite3.connect(file)) as db:
        db.execute("CREATE TABLE other (x)")
    with pytest.raises(SchemaError):
        migrate(file)
    with closing(sqlite3.connect(file)) as db:
        assert db.execute("SELECT name FROM sqlite_schema").fetchall() == [("other",)]


def test_refuses_newer_version(path):
    with closing(sqlite3.connect(path)) as db:
        db.execute("PRAGMA user_version = 6")
    with pytest.raises(SchemaError):
        migrate(path)
    with pytest.raises(SchemaError), transaction(path):
        pass


@pytest.mark.parametrize("broken", ["INVALID SQL;", "CREATE TABLE unfinished ("])
def test_failed_upgrade_rolls_back_schema_and_version(path, monkeypatch, broken):
    upgrade = path.with_suffix(".sql")
    upgrade.write_text("CREATE TABLE temporary_change (x);\n" + broken, encoding="utf8")
    with monkeypatch.context() as patch:
        patch.setattr(sqlite, "_MIGRATIONS", (*sqlite._MIGRATIONS, upgrade))
        with pytest.raises((SchemaError, sqlite3.OperationalError)):
            migrate(path)
    with transaction(path) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0] == 5
        assert not db.execute("SELECT 1 FROM sqlite_schema WHERE name='temporary_change'").fetchone()


def test_existing_sessions_survive_usage_upgrade(tmp_path, monkeypatch):
    file = tmp_path / "previous.sqlite"
    with monkeypatch.context() as patch:
        patch.setattr(sqlite, "_MIGRATIONS", sqlite._MIGRATIONS[:1])
        migrate(file)
        with transaction(file, write=True) as db:
            db.execute("INSERT INTO sessions VALUES ('student',x'01',1,99,0,1)")
    migrate(file)
    migrate(file)
    with transaction(file) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0] == 5
        assert tuple(db.execute("SELECT session_id, speech FROM sessions").fetchone()) == ("student", 1)
        assert not db.execute("SELECT * FROM session_usage").fetchone()
        assert not db.execute("SELECT * FROM app_usage").fetchone()


def test_voice_upgrade_keeps_usage(tmp_path, monkeypatch):
    file = tmp_path / "usage.sqlite"
    with monkeypatch.context() as patch:
        patch.setattr(sqlite, "_MIGRATIONS", sqlite._MIGRATIONS[:2])
        migrate(file)
        with transaction(file, write=True) as db:
            db.execute("INSERT INTO sessions VALUES ('s',x'01',1,99,1,1)")
            db.execute("INSERT INTO session_usage VALUES ('s',5,7)")
            db.execute("INSERT INTO app_usage VALUES (1,5,9)")
    migrate(file)
    migrate(file)
    with transaction(file) as db:
        assert db.execute("SELECT requests FROM session_usage").fetchone()[0] == 7
        assert db.execute("SELECT requests FROM app_usage").fetchone()[0] == 9
        assert not db.execute("SELECT * FROM voice_requests").fetchone()
        assert not db.execute("PRAGMA foreign_key_check").fetchall()


def test_concurrent_first_open(tmp_path):
    file = tmp_path / "race.sqlite"
    barrier = Barrier(2, timeout=5)

    def start():
        barrier.wait()
        migrate(file)

    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(start) for _ in range(2)]
        for job in jobs:
            job.result()
    with transaction(file) as db:
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"


def test_rollback_on_constraint_error(path):
    with pytest.raises(sqlite3.IntegrityError), transaction(path, write=True) as db:
        db.execute("INSERT INTO books VALUES ('b','Book','en',1)")
        db.execute("INSERT INTO pages VALUES ('b',2,'Out of bounds')")
    with transaction(path) as db:
        assert not db.execute("SELECT 1 FROM books").fetchone()


def test_v3_upgrade_retains_learning_history(tmp_path, monkeypatch):
    from backend.app.database.sample_book import add_sample_book

    file = tmp_path / "saved.sqlite"
    with monkeypatch.context() as patch:
        patch.setattr(sqlite, "_MIGRATIONS", sqlite._MIGRATIONS[:3])
        migrate(file)
        add_sample_book(file)
        with transaction(file, write=True) as db:
            db.execute("INSERT INTO sessions VALUES ('s',x'01',10,999,1,1)")
            db.execute("INSERT INTO bookmarks VALUES ('s','seed',2)")
            db.execute("INSERT INTO challenges VALUES ('c','s','seed-storage',NULL,1,0)")
            db.execute("INSERT INTO submissions VALUES "
                       "('s','r','seed-storage','c','answer',1,'en','saved',NULL,NULL)")
            db.execute("INSERT INTO attempts VALUES "
                       "('a','s','r','seed-storage','c',1,11,'partial',?)", ('{"evidence":"kept"}',))
            db.execute("INSERT INTO reviews VALUES ('s','seed-storage','a',99)")
            tables = ("sessions","bookmarks","pages","required_ideas","challenges","submissions","attempts","reviews")
            before = {t: db.execute(f"SELECT * FROM {t}").fetchall() for t in tables}
    migrate(file)
    migrate(file)
    with transaction(file) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert db.execute("SELECT current FROM questions WHERE question_id='seed-storage'").fetchone()[0] == 1
        for table, rows in before.items():
            assert db.execute(f"SELECT * FROM {table}").fetchall() == rows


def test_v4_to_v5_adds_summary_cache_without_replacing_books(tmp_path, monkeypatch):
    file = tmp_path / "v4.sqlite"
    with monkeypatch.context() as patch:
        patch.setattr(sqlite, "_MIGRATIONS", sqlite._MIGRATIONS[:4])
        migrate(file)
        with transaction(file, write=True) as db:
            db.execute("INSERT INTO books VALUES ('existing','Unchanged','en',1)")
    migrate(file)
    migrate(file)
    with transaction(file) as db:
        assert db.execute("SELECT title FROM books").fetchone()[0] == "Unchanged"
        assert not db.execute("SELECT * FROM missed_summaries").fetchall()
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
