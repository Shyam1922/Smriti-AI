"""Opening the app, reading pages and saving a place."""
from ..core.errors import ServiceError
from ..schemas.records import Bookmark, Opening, Page
from .books import library
from .chapter_state import owned, select_book
from .reviews import summary
from .store import Context, Store, Visit


def find_page(visit: Visit, book_id: str, page: int) -> Page:
    db = visit.db
    book = owned(visit, book_id)
    # Compare here, because the database can't hold a very large number.
    if book is None or not 1 <= page <= book["total_pages"]:
        raise ServiceError("not_found")
    row = db.execute(
        "SELECT text, EXISTS (SELECT 1 FROM questions WHERE book_id = pages.book_id AND page = pages.page AND current)"
        " OR EXISTS (SELECT 1 FROM page_segments s WHERE s.book_id=pages.book_id AND s.page=pages.page"
        " AND json_array_length(ends)>=2 AND length(pages.text)<=1200) AS asks"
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
            snapshot = library(visit)
            if not snapshot.books:
                raise ServiceError("unavailable")
            selected = snapshot.books[0]
            active = {q.challenge_id: q for entry in snapshot.books for q in entry.open_challenges}
            question = next((active[row[0]] for row in visit.db.execute(
                "SELECT challenge_id FROM challenges LEFT JOIN challenge_order USING(challenge_id)"
                " WHERE session_id=? AND NOT closed ORDER BY sequence DESC,challenges.rowid DESC",
                (visit.session_id,)) if row[0] in active), None)
            return Opening(
                book=selected.book,
                bookmark=selected.bookmark,
                open_challenge=question,
                **dict(summary(visit)),
            )

        return await self._store.visit(ctx, work, write=False)

    async def read_page(self, ctx: Context, book_id: str, page: int) -> Page:
        def work(visit: Visit) -> Page:
            found = find_page(visit, book_id, page)
            select_book(visit, book_id)
            return found

        # Without an activity ID nothing is saved, so other students needn't wait.
        return await self._store.visit(ctx, work, write=ctx.activity_id is not None)

    async def save_bookmark(self, ctx: Context, book_id: str, page: int) -> Bookmark:
        def work(visit: Visit) -> Bookmark:
            find_page(visit, book_id, page)
            visit.db.execute(
                "INSERT INTO bookmarks (session_id, book_id, page) VALUES (?, ?, ?)"
                " ON CONFLICT (session_id, book_id) DO UPDATE SET page = excluded.page",
                (visit.session_id, book_id, page),
            )
            select_book(visit, book_id)
            return Bookmark(book_id=book_id, page=page)

        return await self._store.visit(ctx, work)
