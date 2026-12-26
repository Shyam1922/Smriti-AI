"""Which reviews are due, and when the next one is."""
from ..schemas.records import DueReview, ReviewSummary
from .store import Context, Store, Visit, from_micros


def summary(visit: Visit) -> ReviewSummary:
    rows = visit.db.execute(
        "SELECT attempts.challenge_id, questions.book_id, questions.page, reviews.due_at"
        " FROM reviews JOIN attempts USING (attempt_id)"
        " JOIN questions ON questions.question_id = reviews.question_id"
        " WHERE reviews.session_id = ? AND reviews.due_at IS NOT NULL"
        " ORDER BY reviews.due_at, attempts.challenge_id",
        (visit.session_id,),
    ).fetchall()
    return ReviewSummary(
        due_reviews=[
            DueReview(**{**row, "due_at": from_micros(row["due_at"])}) for row in rows if row["due_at"] <= visit.now
        ],
        next_review_at=from_micros(rows[0]["due_at"]) if rows else None,
    )


class ReviewService:
    def __init__(self, store: Store):
        self._store = store

    async def due_reviews(self, ctx: Context) -> ReviewSummary:
        return await self._store.visit(ctx, summary, write=False)
