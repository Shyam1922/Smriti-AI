"""Storage invariants only. These rows are synthetic, never application seed data."""
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest

from backend.app.database.sqlite import migrate, transaction


@pytest.fixture
def path(tmp_path):
    file = tmp_path / "records.sqlite"
    migrate(file)
    with transaction(file, write=True) as db:
        db.execute("INSERT INTO books VALUES ('book','Example','en',1)")
        db.execute("INSERT INTO pages VALUES ('book',1,'Example text')")
        db.execute("INSERT INTO questions VALUES ('q','book',1,'Question?','en',1)")
        db.execute("INSERT INTO required_ideas VALUES ('q','idea','criterion',0,7,'Example')")
        for owner in ("a", "b"):
            db.execute("INSERT INTO sessions VALUES (?, ?, 10, 100, NULL, NULL)", (owner, owner.encode()))
            db.execute("INSERT INTO bookmarks VALUES (?, 'book', 1)", (owner,))
            db.execute("INSERT INTO activity_ids VALUES (?, 'same-id')", (owner,))
            db.execute("INSERT INTO challenges VALUES (?, ?, 'q', NULL, 0, 0)", (owner, owner))
    return file


def claim(db, owner="a", request="r", challenge=None):
    db.execute(
        "INSERT INTO submissions VALUES (?, ?, 'q', ?, ?, 0, 'en', 'pending', ?, 50)",
        (owner, request, challenge or owner, "मैंने 'example' पढ़ा 🌱", "lease-" + owner),
    )


def save(db, owner="a", due=90):
    db.execute(
        "UPDATE submissions SET state='saved', claim_token=NULL, claim_until=NULL "
        "WHERE session_id=? AND request_id='r' AND claim_token=?",
        (owner, "lease-" + owner),
    )
    db.execute(
        "INSERT INTO attempts VALUES (?, ?, 'r', 'q', ?, 0, 30, 'partial', ?)",
        (owner, owner, owner, '{"result":"partial"}'),
    )
    db.execute("INSERT INTO reviews VALUES (?, 'q', ?, ?)", (owner, owner, due))


@pytest.mark.parametrize("statement", [
    "UPDATE sessions SET speech=1",
    "UPDATE sessions SET speech=2, text_assessment=0",
    "INSERT INTO sessions VALUES ('c',x'61',10,100,NULL,NULL)",
    "INSERT INTO activity_ids VALUES ('a','same-id')",
    "INSERT INTO bookmarks VALUES ('a','book',1)",
    "UPDATE bookmarks SET page=2",
    "UPDATE pages SET text='edited'",
    "INSERT INTO challenges VALUES ('other','a','q',NULL,0,0)",
    "UPDATE challenges SET review_of='b' WHERE session_id='a'",
    "INSERT INTO required_ideas VALUES ('q','empty','test',7,7,'')",
])
def test_invalid_rows(path, statement):
    with pytest.raises(sqlite3.IntegrityError), transaction(path, write=True) as db:
        db.execute(statement)


@pytest.mark.parametrize("bad", ["", " ", "x.y", "a" * 65, "é", "x\x00y"])
def test_both_id_fields_reject_invalid_ids(path, bad):
    with transaction(path, write=True) as db:
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("INSERT INTO activity_ids VALUES ('a',?)", (bad,))
        with pytest.raises(sqlite3.IntegrityError):
            claim(db, request=bad)


def test_claim_ownership_and_retries(path):
    with transaction(path, write=True) as db:
        with pytest.raises(sqlite3.IntegrityError):
            claim(db, challenge="b")
        claim(db)
        with pytest.raises(sqlite3.IntegrityError):
            claim(db, request="another")
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("UPDATE submissions SET state='failed'")
        db.execute("UPDATE submissions SET state='failed', claim_token=NULL, claim_until=NULL")
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("UPDATE submissions SET answer='changed'")
        with pytest.raises(sqlite3.IntegrityError):
            claim(db)
        db.execute("UPDATE submissions SET state='pending', claim_token='new', claim_until=70")
        assert db.execute("SELECT answer FROM submissions").fetchone()[0] == "मैंने 'example' पढ़ा 🌱"


def test_only_one_concurrent_claim(path):
    barrier = Barrier(2, timeout=5)

    def submit(request):
        barrier.wait()
        try:
            with transaction(path, write=True) as db:
                claim(db, request=request)
        except sqlite3.IntegrityError:
            return False
        return True

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(submit, ["one", "two"])) == [False, True]
    with transaction(path) as db:
        assert db.execute("SELECT count(*) FROM submissions").fetchone()[0] == 1


def test_open_successor_and_assistance(path):
    with transaction(path, write=True) as db:
        db.execute("UPDATE challenges SET source_viewed=1 WHERE challenge_id='a'")
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("UPDATE challenges SET source_viewed=0 WHERE challenge_id='a'")
        db.execute("UPDATE challenges SET closed=1 WHERE challenge_id='a'")
        db.execute("INSERT INTO challenges VALUES ('next','a','q','a',0,0)")
        with pytest.raises(sqlite3.IntegrityError):
            db.execute("UPDATE challenges SET closed=0 WHERE challenge_id='a'")


def test_grade_and_schedule_roll_back_together(path):
    with transaction(path, write=True) as db:
        claim(db)
    with pytest.raises(sqlite3.IntegrityError), transaction(path, write=True) as db:
        save(db, due=101)
    with transaction(path) as db:
        assert db.execute("SELECT state FROM submissions").fetchone()[0] == "pending"
        for table in ("attempts", "reviews"):
            assert not db.execute(f"SELECT 1 FROM {table}").fetchone()


def test_commit_requires_feedback_and_rolls_back_missing_attempt(path):
    with transaction(path, write=True) as db:
        claim(db)
    with pytest.raises(sqlite3.IntegrityError, match="FOREIGN KEY"), transaction(path, write=True) as db:
        db.execute("UPDATE submissions SET state='saved', claim_token=NULL, claim_until=NULL")
    with transaction(path) as db:
        assert tuple(db.execute("SELECT state, claim_token FROM submissions").fetchone()) == ("pending", "lease-a")


def test_pending_request_cannot_have_feedback(path):
    with transaction(path, write=True) as db:
        claim(db)
        with pytest.raises(sqlite3.IntegrityError, match="finalized"):
            db.execute("INSERT INTO attempts VALUES ('id','a','r','q','a',0,30,'partial','{}')")


@pytest.mark.parametrize("text,speech", [(0, 0), (0, 1), (1, 0), (1, 1)])
def test_independent_permissions(path, text, speech):
    with transaction(path, write=True) as db:
        db.execute("UPDATE sessions SET text_assessment=?, speech=? WHERE session_id='a'", (text, speech))
    with transaction(path) as db:
        rows = db.execute("SELECT text_assessment,speech FROM sessions ORDER BY session_id")
        assert [tuple(row) for row in rows] == [(text, speech), (None, None)]


def test_saved_grade_and_schedule_limits(path):
    with transaction(path, write=True) as db:
        claim(db)
        save(db, due=None)
        db.execute("UPDATE reviews SET due_at=100")
        for sql in (
            "UPDATE reviews SET due_at=101",
            "UPDATE sessions SET expires_at=99",
            "UPDATE submissions SET state='failed'",
            "UPDATE attempts SET feedback_json='{}'",
            "INSERT INTO reviews VALUES ('a','q','a',50)",
            "INSERT INTO reviews VALUES ('b','q','a',50)",
            "INSERT INTO attempts SELECT 'other',session_id,request_id,question_id,challenge_id,"
            "assisted,assessed_at,result,feedback_json FROM attempts",
        ):
            with pytest.raises(sqlite3.IntegrityError):
                db.execute(sql)


def test_delete_only_one_owner_and_keep_shared_content(path):
    with transaction(path, write=True) as db:
        for owner in ("a", "b"):
            claim(db, owner)
            save(db, owner)
        db.execute("UPDATE challenges SET closed=1 WHERE challenge_id='a'")
        db.execute("INSERT INTO challenges VALUES ('next','a','q','a',0,0)")
        db.execute("DELETE FROM sessions WHERE session_id=?", ("a",))
    with transaction(path) as db:
        for table in ("sessions", "activity_ids", "bookmarks", "challenges", "submissions", "attempts", "reviews"):
            assert [row[0] for row in db.execute(f"SELECT session_id FROM {table}")] == ["b"]
        for table in ("books", "pages", "questions", "required_ideas"):
            assert db.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 1
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
