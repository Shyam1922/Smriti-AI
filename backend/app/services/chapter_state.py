"""Shared transaction rules for chapter ownership, consent and action IDs."""
import hashlib
import json
import os
import re

from ..core.errors import ServiceError
from ..database.sample_book import BOOK_ID
from .store import Visit


def owned(visit: Visit, book_id: str):
    row = visit.db.execute(
        "SELECT b.* FROM books b LEFT JOIN private_books p USING(book_id)"
        " WHERE b.book_id=? AND (b.book_id=? OR p.session_id=?)",
        (book_id, BOOK_ID, visit.session_id),
    ).fetchone()
    if row is None:
        raise ServiceError("not_found")
    return row


def permissions(v):
    row = v.db.execute(
        "SELECT allowed,revision,text_revision,speech_revision FROM chapter_settings WHERE session_id=?",
        (v.session_id,),
    ).fetchone()
    return tuple(row) if row else (None, 0, 0, 0)


def require_chapter(v, purpose=None):
    allowed, revision, text, speech = permissions(v)
    if not allowed:
        raise ServiceError("consent_required")
    return revision, {"text": text, "speech": speech, None: 0}[purpose]


def require_live(*, voice=False):
    switch = "SMRITI_LIVE_SPEECH" if voice else "SMRITI_LIVE_CHECKS"
    if any(os.environ.get(key) != "1" for key in ("SMRITI_LIVE_CHAPTERS", switch)):
        raise ServiceError("unavailable")


def select_book(v, book_id, challenge_id=None):
    v.renew()
    if v.renewed:
        v.db.execute("INSERT OR REPLACE INTO last_used(session_id,book_id) VALUES (?,?)",
                     (v.session_id, book_id))
        if challenge_id:
            v.db.execute("INSERT OR REPLACE INTO challenge_order(challenge_id) VALUES (?)", (challenge_id,))


def fingerprint(*args):
    return hashlib.sha256(json.dumps(args, ensure_ascii=False, separators=(",", ":")).encode()).digest()


def bind(v, operation, *fields, book_id=None, page=None):
    if not isinstance(v.activity_id, str) or not re.fullmatch("[a-zA-Z0-9_-]{1,64}", v.activity_id):
        raise ServiceError("invalid_input")
    key = (v.session_id, v.activity_id)
    digest = fingerprint(operation, *fields)
    row = v.db.execute("SELECT * FROM chapter_actions WHERE session_id=? AND activity_id=?", key).fetchone()
    if row:
        if row["digest"] != digest:
            raise ServiceError("request_conflict")
    else:
        if v.db.execute(
            "SELECT 1 FROM activity_ids WHERE session_id=? AND activity_id=?"
            " UNION ALL SELECT 1 FROM submissions WHERE session_id=? AND request_id=?"
            " UNION ALL SELECT 1 FROM voice_requests WHERE session_id=? AND action IN ('record:'||?, 'play:'||?)",
            (*key, *key, *key, v.activity_id),
        ).fetchone():
            raise ServiceError("request_conflict")
        v.db.execute("INSERT INTO chapter_actions(session_id,activity_id,digest,book_id,page) VALUES(?,?,?,?,?)",
                     (*key, digest, book_id, page))
        # Keep the first-use digest even if validation or a quota check later fails.
        v.db.execute("SAVEPOINT after_binding")
        v.new_binding = True
    v.chapter_action = True
    return row


async def bound_action(store, ctx, work):
    """Commit just the new binding on a service error. Roll back all other effects."""
    def run(v):
        try:
            return work(v)
        except ServiceError as error:
            if not v.new_binding:
                raise
            v.db.execute("ROLLBACK TO after_binding")
            v.renewed = False
            return error

    result = await store.visit(ctx, run)
    if isinstance(result, ServiceError):
        raise result
    return result


def finish(v, result, book_id=None):
    v.chapter_action = True
    v.db.execute("UPDATE chapter_actions SET result=?,book_id=coalesce(?,book_id),token=NULL,lease=NULL"
                 " WHERE session_id=? AND activity_id=?", (result, book_id, v.session_id, v.activity_id))


def check_busy(v, book_id, page):
    key = (v.session_id, book_id, page)
    v.db.execute(
        "UPDATE chapter_actions SET token=NULL,lease=NULL,"
        " error=CASE WHEN dispatched THEN 'generation_timeout' END"
        " WHERE session_id=? AND book_id=? AND page=? AND lease<=?", (*key, v.now),
    )
    if v.db.execute("SELECT 1 FROM chapter_actions WHERE session_id=? AND book_id=? AND page=?"
                    " AND token IS NOT NULL", key).fetchone():
        raise ServiceError("in_progress", 2)


def replaceable(v, challenge_id):
    return bool(v.db.execute(
        "SELECT 1 FROM challenges c JOIN questions q USING(question_id)"
        " JOIN private_books b USING(book_id) WHERE b.session_id=? AND c.session_id=?"
        " AND c.challenge_id=? AND NOT c.closed AND q.current AND c.review_of IS NULL"
        " AND NOT EXISTS (SELECT 1 FROM attempts WHERE question_id=q.question_id)"
        " AND NOT EXISTS (SELECT 1 FROM reviews WHERE question_id=q.question_id)",
        (v.session_id, v.session_id, challenge_id),
    ).fetchone())
