"""Puts the original sample book and its question into the database."""
import sqlite3
from pathlib import Path

from .sqlite import transaction

BOOK_ID = "seed"
_PAGES = (
    "Seed banks preserve different varieties of plants by storing their seeds for future use.",
    "A seed bank keeps seeds cool and dry to slow ageing. Staff periodically test whether the seeds"
    " still sprout. If too few sprout, staff grow a fresh crop to replace the stored seeds.",
)
_QUESTION_ID, _QUESTION_PAGE = "seed-storage", 2
_QUESTION = "Why do seed banks control storage conditions and also test seeds?"
# What a good answer explains, and the sentence that says it. The question and
# these texts match the ones sent for checking in intelligence/prompts.py.
_IDEAS = (
    (
        "storage",
        "Storage slows ageing or keeps seeds usable longer.",
        "A seed bank keeps seeds cool and dry to slow ageing.",
    ),
    (
        "germination",
        "Tests check whether seeds can still grow.",
        "Staff periodically test whether the seeds still sprout.",
    ),
)


def owns_excerpt(idea_id: str, excerpt: str) -> bool:
    """An exact match elsewhere on the page is not evidence for this idea."""
    return any(key == idea_id and sentence == excerpt for key, _, sentence in _IDEAS)


def matches_checker(db: sqlite3.Connection, question_id: str) -> bool:
    """The current checker only knows this edition, question and pair of criteria.

    Check provenance independently from offsets: a later highlighting error
    can still produce valid written feedback.
    """
    question = db.execute(
        "SELECT book_id, page, question FROM questions WHERE question_id=?", (question_id,)
    ).fetchone()
    if not question or tuple(question) != (BOOK_ID, _QUESTION_PAGE, _QUESTION):
        return False
    rows = db.execute(
        "SELECT idea_id, criterion FROM required_ideas WHERE question_id=?", (question_id,)
    )
    return dict(rows) == {idea: criterion for idea, criterion, _ in _IDEAS}


def add_sample_book(path: Path) -> None:
    """Safe to run at every start. A published book is never changed."""
    with transaction(path, write=True) as db:
        if db.execute("SELECT 1 FROM books WHERE book_id = ?", (BOOK_ID,)).fetchone():
            return
        db.execute(
            "INSERT INTO books (book_id, title, language, total_pages) VALUES (?, ?, 'en', ?)",
            (BOOK_ID, "The Science of Seeds", len(_PAGES)),
        )
        db.executemany(
            "INSERT INTO pages (book_id, page, text) VALUES (?, ?, ?)",
            [(BOOK_ID, number, text) for number, text in enumerate(_PAGES, 1)],
        )
        db.execute(
            "INSERT INTO questions (question_id, book_id, page, question, language) VALUES (?, ?, ?, ?, 'en')",
            (_QUESTION_ID, BOOK_ID, _QUESTION_PAGE, _QUESTION),
        )
        text = _PAGES[_QUESTION_PAGE - 1]
        for idea_id, criterion, excerpt in _IDEAS:
            start = text.index(excerpt)
            db.execute(
                "INSERT INTO required_ideas (question_id, idea_id, criterion, start_offset, end_offset, excerpt)"
                " VALUES (?, ?, ?, ?, ?, ?)",
                (_QUESTION_ID, idea_id, criterion, start, start + len(excerpt), excerpt),
            )
