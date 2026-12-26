"""Opening the app, reading pages and saving a place."""
import sqlite3

from ..core.errors import ServiceError
from ..schemas.records import Book, Bookmark, OpenChallenge, Opening, Page
from .reviews import summary
from .store import Context, Store, Visit


def find_page(db: sqlite3.Connection, book_id: str, page: int) -> Page:
    book = db.execute("SELECT language, total_pages FROM books WHERE book_id = ?", (book_id,)).fetchone()
    # Compare here, because the database can't hold a very large number.
    if book is None or not 1 <= page <= book["total_pages"]:
        raise ServiceError("not_found")
    row = db.execute(
        "SELECT text, EXISTS (SELECT 1 FROM questions WHERE book_id = pages.book_id AND page = pages.page) AS asks"
        " FROM pages WHERE book_id = ? AND page = ?",
        (book_id, page),
    ).fetchone()
    if row is None:
        raise ServiceError("unavailable")
    return Page(
        book_id=book_id,
        page=page,
        total_pages=book["total_pages"],
        language=book["language"],
        text=row["text"],
        recall_available=row["asks"],
    )


class ReadingService:
    def __init__(self, store: Store):
        self._store = store

    async def open_reader(self, ctx: Context) -> Opening:
        def work(visit: Visit) -> Opening:
            book = visit.db.execute(
                "SELECT book_id, title, language, total_pages FROM books ORDER BY book_id LIMIT 1"
            ).fetchone()
            if book is None:
                raise ServiceError("unavailable")
            bookmark = visit.db.execute(
                "SELECT book_id, page FROM bookmarks WHERE session_id = ? AND book_id = ?",
                (visit.session_id, book["book_id"]),
            ).fetchone()
            question = visit.db.execute(
                "SELECT challenge_id, question, language, source_viewed, book_id, page"
                " FROM challenges JOIN questions USING (question_id)"
                " WHERE session_id = ? AND closed = 0 ORDER BY challenges.rowid DESC LIMIT 1",
                (visit.session_id,),
            ).fetchone()
            return Opening(
                book=Book(**book),
                bookmark=bookmark and Bookmark(**bookmark),
                open_challenge=question and OpenChallenge(**question),
                **dict(summary(visit)),
            )

        return await self._store.visit(ctx, work, write=False)

    async def read_page(self, ctx: Context, book_id: str, page: int) -> Page:
        def work(visit: Visit) -> Page:
            found = find_page(visit.db, book_id, page)
            visit.renew()
            return found

        # Without an activity ID nothing is saved, so other students needn't wait.
        return await self._store.visit(ctx, work, write=ctx.activity_id is not None)

    async def save_bookmark(self, ctx: Context, book_id: str, page: int) -> Bookmark:
        def work(visit: Visit) -> Bookmark:
            find_page(visit.db, book_id, page)
            visit.db.execute(
                "INSERT INTO bookmarks (session_id, book_id, page) VALUES (?, ?, ?)"
                " ON CONFLICT (session_id, book_id) DO UPDATE SET page = excluded.page",
                (visit.session_id, book_id, page),
            )
            visit.renew()
            return Bookmark(book_id=book_id, page=page)

        return await self._store.visit(ctx, work)
