"""Private, immutable chapters. Only the injected local splitter sees unsaved input."""
import json
import secrets
from collections.abc import Callable
from dataclasses import dataclass
from itertools import accumulate
from pathlib import Path
from shutil import disk_usage

from ..core.errors import ServiceError
from ..database.sample_book import BOOK_ID
from ..schemas.records import Book, Bookmark, ChapterInput, Library, LibraryEntry, Missed, OpenChallenge
from .chapter_state import bind, bound_action, finish, owned, permissions, replaceable, select_book
from .missed import counts, open_missed
from .store import Context, Store

Splitter = Callable[[str], list[list[str]]]

# Sessions are free to start, so no visitor may fill the disk that everybody's answers need.
MOST_STORED = 300 * 1024 * 1024
# Leave room for SQLite journals and ongoing student activity.
MIN_FREE = 16 * 1024 * 1024


def check_capacity(v, *, after_insert=False):
    used = stored_bytes(v)
    if used > MOST_STORED or (used == MOST_STORED and not after_insert):
        raise ServiceError("unavailable")
    path = v.db.execute("PRAGMA database_list").fetchone()[2]
    try:
        if disk_usage(Path(path).parent).free < MIN_FREE:
            raise ServiceError("unavailable")
    except OSError:
        raise ServiceError("unavailable") from None


def stored_bytes(v) -> int:
    """What the database holds, without the space that deleted data left free."""
    pages, free, size = (v.db.execute(f"PRAGMA {name}").fetchone()[0]
                         for name in ("page_count", "freelist_count", "page_size"))
    return (pages - free) * size


@dataclass(frozen=True)
class BookGrant:
    book: Book
    created: bool


def library(v):
    entries, eligible = [], []
    missed = counts(v)
    rows = v.db.execute(
        "SELECT b.* FROM books b LEFT JOIN private_books p USING(book_id)"
        " LEFT JOIN last_used l ON l.book_id=b.book_id AND l.session_id=?"
        " WHERE b.book_id=? OR p.session_id=? ORDER BY l.sequence DESC,b.book_id",
        (v.session_id, BOOK_ID, v.session_id),
    )
    for book in rows:
        key = (v.session_id, book["book_id"])
        mark = v.db.execute("SELECT book_id,page FROM bookmarks WHERE session_id=? AND book_id=?", key).fetchone()
        questions = tuple(OpenChallenge(**row) for row in v.db.execute(
            "SELECT challenge_id,question,language,source_viewed,book_id,page FROM challenges"
            " JOIN questions USING(question_id) WHERE session_id=? AND book_id=? AND NOT closed ORDER BY page", key,
        ))
        eligible.extend(q.challenge_id for q in questions if replaceable(v, q.challenge_id))
        entries.append(LibraryEntry(book=Book(**book), missed=missed.get(book["book_id"], 0),
                                    kind="sample" if book["book_id"] == BOOK_ID else "private",
                                    bookmark=mark and Bookmark(**mark), open_challenges=questions))
    return Library(books=entries, chapter_processing=permissions(v)[0], replaceable_ids=sorted(eligible))


class BookService:
    def __init__(self, store: Store, split_pages: Splitter | None, *, summaries=False):
        self.summaries = summaries
        self.store = store
        self.split = split_pages

    async def list_books(self, ctx: Context) -> Library:
        return await self.store.visit(ctx, library, write=False)

    async def open_missed(self, ctx: Context, book_id: str, language: str) -> Missed:
        return await open_missed(self.store, ctx, book_id, language, self.summaries)

    async def add_book(self, ctx: Context, client_request_id: str, title: str, text: str) -> BookGrant:
        try:
            ChapterInput(client_request_id=client_request_id, title=title, text=text)
        except ValueError:
            raise ServiceError("invalid_input") from None
        if client_request_id != ctx.activity_id:
            raise ServiceError("invalid_input")

        def insert(v):
            replay = bind(v, "add", title, text)
            if replay and replay["result"]:
                return BookGrant(Book(**owned(v, replay["result"])), False)
            if v.db.execute("SELECT count(*) FROM private_books WHERE session_id=?",
                            (v.session_id,)).fetchone()[0] >= 5:
                raise ServiceError("book_limit")
            if self.split is None:
                raise ServiceError("unavailable")
            check_capacity(v)
            try:
                pages = self.split(text)
                if (not isinstance(pages, list) or not pages
                        or any(not isinstance(p, list) or not p or any(not s.strip() for s in p)
                               or len(p) > 1 and len("".join(p)) > 1200 for p in pages)
                        or "".join(s for p in pages for s in p) != text):
                    raise ValueError
            except Exception:
                raise ServiceError("internal_error") from None
            book = Book(book_id=secrets.token_urlsafe(16), title=title, language="und", total_pages=len(pages))
            v.db.execute("INSERT INTO books VALUES (?,?,?,?)", (book.book_id, title, "und", len(pages)))
            v.db.execute("INSERT INTO private_books VALUES (?,?)", (book.book_id, v.session_id))
            for number, segments in enumerate(pages, 1):
                ends = list(accumulate(map(len, segments)))
                v.db.execute("INSERT INTO pages VALUES (?,?,?)", (book.book_id, number, "".join(segments)))
                v.db.execute("INSERT INTO page_segments VALUES (?,?,?)", (book.book_id, number, json.dumps(ends)))
            finish(v, book.book_id, book.book_id)
            select_book(v, book.book_id)
            # Include indexes, segment metadata and session updates before commit.
            # bound_action rolls back everything except the request digest.
            check_capacity(v, after_insert=True)
            return BookGrant(book, True)

        return await bound_action(self.store, ctx, insert)

    async def delete_book(self, ctx: Context, book_id: str) -> None:
        def remove(v):
            owned(v, book_id)
            if book_id == BOOK_ID:
                raise ServiceError("not_found")
            bind(v, "delete", book_id, book_id=book_id)
            selected = library(v).books[0].book.book_id == book_id
            tokens = [r[0] for r in v.db.execute(
                "SELECT token FROM voice_requests WHERE session_id=? AND (book_id=? OR action LIKE 'record:%')",
                (v.session_id, book_id))]
            v.db.execute("PRAGMA secure_delete=ON")
            v.db.execute("DELETE FROM voice_requests WHERE session_id=? AND action LIKE 'record:%'", (v.session_id,))
            v.db.execute("DELETE FROM private_books WHERE session_id=? AND book_id=?", (v.session_id, book_id))
            if selected:
                select_book(v, BOOK_ID)
            else:
                v.renew()
            return tokens

        for token in await bound_action(self.store, ctx, remove):
            self.store.forget_voice(ctx.session_id, token)
