"""Asking a question about a page, and starting a review of it."""
import secrets
import sqlite3
import time
from dataclasses import dataclass

from ..core.errors import ServiceError
from ..database.sample_book import BOOK_ID, matches_checker
from ..intelligence.generation import StoredGeneration
from ..schemas.records import Answer, AnswerIdea, Challenge, SourceView
from .chapter_state import bind, bound_action, check_busy, finish, fingerprint, owned, replaceable, select_book
from .generation import Claim, Writer, claim
from .prepared import segments_for, snapshot, verified
from .evidence import RequiredIdea, verify
from .reading import find_page
from .store import Context, Store, Visit


@dataclass(frozen=True)
class ChallengeGrant:
    created: bool
    challenge: Challenge


def required_ideas(db: sqlite3.Connection, question_id: str) -> list[RequiredIdea]:
    rows = db.execute(
        "SELECT idea_id, start_offset, end_offset, excerpt FROM required_ideas"
        " WHERE question_id = ? ORDER BY start_offset",
        (question_id,),
    )
    return [RequiredIdea(*row) for row in rows]


def being_checked(visit: Visit, question_id: str) -> bool:
    """Whether an answer to this question is with the checker now. Clears abandoned checks first."""
    where = "session_id = ? AND question_id = ? AND state = 'pending'"
    ids = (visit.session_id, question_id)
    visit.db.execute(
        "UPDATE submissions SET state = 'failed', claim_token = NULL, claim_until = NULL"
        f" WHERE {where} AND claim_until <= ?",
        (*ids, visit.now),
    )
    return visit.db.execute(f"SELECT 1 FROM submissions WHERE {where}", ids).fetchone() is not None


def find_challenge(visit: Visit, challenge_id: str) -> sqlite3.Row:
    """Only ever finds the student's own question."""
    row = visit.db.execute(
        "SELECT challenge_id, question_id, book_id, page, source_viewed, closed"
        " FROM challenges JOIN questions USING (question_id) WHERE session_id = ? AND challenge_id = ?",
        (visit.session_id, challenge_id),
    ).fetchone()
    if row is None:
        raise ServiceError("not_found")
    owned(visit, row["book_id"])
    return row


def update_challenge(visit: Visit, challenge_id: str, *, source_viewed: bool = False, closed: bool = False) -> None:
    """Neither mark is ever taken back."""
    visit.db.execute(
        "UPDATE challenges SET source_viewed = max(source_viewed, ?), closed = max(closed, ?)"
        " WHERE session_id = ? AND challenge_id = ?",
        (source_viewed, closed, visit.session_id, challenge_id),
    )


def _answer(visit: Visit, challenge: sqlite3.Row) -> Answer:
    """Read the original pair even for a retired question. Never expose an untrusted criterion."""
    qid = challenge["question_id"]
    page = find_page(visit, challenge["book_id"], challenge["page"])
    rows = [tuple(row) for row in visit.db.execute(
        "SELECT idea_id, criterion, start_offset, end_offset, excerpt FROM required_ideas"
        " WHERE question_id=? ORDER BY start_offset", (qid,))]
    if len(rows) != 2:
        raise ServiceError("unavailable")
    if page.book_id == BOOK_ID:
        if not matches_checker(visit.db, qid):
            raise ServiceError("unavailable")
        expected = rows
    else:
        # Reconstruct the original rows independently of damaged highlight offsets.
        # snapshot() requires a current question and rejects even a single bad highlight.
        saved = visit.db.execute(
            "SELECT question, language, details, binding FROM questions"
            " JOIN generated_questions USING(question_id) WHERE question_id=?", (qid,)).fetchone()
        if not saved:
            raise ServiceError("unavailable")
        try:
            generated = StoredGeneration.model_validate_json(saved["details"])
            segments = segments_for(visit, page)
            by_answer = {row[1]: row for row in rows}
            rows = [by_answer[idea.criterion] for idea in generated.ideas]
            expected = verified(page, segments, generated, [row[0] for row in rows])
            if ((saved["question"], saved["language"]) != (generated.question, generated.language)
                    or saved["binding"] != fingerprint(qid, page.book_id, page.page, segments, saved["details"], expected)):
                raise ValueError
        except (KeyError, ValueError):
            raise ServiceError("unavailable") from None

    evidence = verify(page, [RequiredIdea(key, start, end, text) for key, _, start, end, text in expected])
    return Answer(challenge_id=challenge["challenge_id"], ideas=tuple(
        AnswerIdea(idea_id=row[0], answer=row[1], evidence=span if row == original else None)
        for row, original, span in zip(rows, expected, evidence, strict=True)
    ))


class ChallengeService:
    def __init__(self, store: Store, *, generate=None, offline_demo=False):
        self.writer = Writer(store, generate, offline_demo)
        self._store = store

    async def create_challenge(
        self, ctx: Context, book_id: str, page: int, review_of: str | None
    ) -> ChallengeGrant:
        return await self._start(ctx, book_id, page, review_of, None)

    async def replace_challenge(self, ctx: Context, challenge_id: str) -> ChallengeGrant:
        return await self._start(ctx, None, None, None, challenge_id)

    async def _start(self, ctx, requested_book, requested_page, review_of, parent):
        deadline = min(ctx.deadline, time.monotonic()+20)

        def work(visit: Visit) -> ChallengeGrant | Claim:
            old = find_challenge(visit, parent) if parent is not None else None
            book_id, page = (old["book_id"], old["page"]) if old else (requested_book, requested_page)
            found = find_page(visit, book_id, page)
            private = book_id != BOOK_ID
            if private or old:
                previous = bind(visit, "replace" if old else "start", book_id, page, parent, review_of,
                                book_id=book_id, page=page)
                if previous and previous["error"]:
                    raise ServiceError(previous["error"], previous["delay"])
                if previous and previous["result"]:
                    saved = find_challenge(visit, previous["result"])
                    if saved["closed"]:
                        raise ServiceError("challenge_closed")
                    snapshot(visit, saved["question_id"], "resume")
                    row = visit.db.execute("SELECT question,language FROM questions WHERE question_id=?",
                                           (saved["question_id"],)).fetchone()
                    return ChallengeGrant(False, Challenge(challenge_id=saved["challenge_id"], **row,
                                                          source_viewed=saved["source_viewed"]))
                if previous and previous["dispatched"] and previous["lease"] <= visit.now:
                    raise ServiceError("generation_timeout")
                check_busy(visit, book_id, page)
            if old:
                if old["closed"]:
                    raise ServiceError("challenge_closed")
                if being_checked(visit, old["question_id"]):
                    raise ServiceError("in_progress", 2)
                if not replaceable(visit, parent):
                    raise ServiceError("replacement_unavailable")
                snapshot(visit, old["question_id"], "replace")
                return claim(visit, found, parent)
            question = visit.db.execute(
                "SELECT question_id, question, language FROM questions WHERE book_id = ? AND page = ? AND current",
                (book_id, page),
            ).fetchone()
            if question is None:
                if private and found.recall_available and review_of is None:
                    return claim(visit, found)
                raise ServiceError("not_found")
            question_id = question["question_id"]
            if review_of is not None and find_challenge(visit, review_of)["question_id"] != question_id:
                raise ServiceError("not_found")

            if private:
                snapshot(visit, question_id, "resume")
            current = self._open_one(visit, question_id)
            if review_of is not None:
                current = self._for_review(visit, question_id, review_of, current)
            created = current is None
            if created:
                evidence = verify(found, required_ideas(visit.db, question_id))
                if (not private and not matches_checker(visit.db, question_id)) or not evidence or None in evidence:
                    raise ServiceError("unavailable")  # the prepared question is broken
                visit.db.execute(
                    "INSERT INTO challenges (challenge_id, session_id, question_id, review_of) VALUES (?, ?, ?, ?)",
                    (secrets.token_urlsafe(16), visit.session_id, question_id, review_of),
                )
                current = self._open_one(visit, question_id)
            if private:
                finish(visit, current["challenge_id"])
            select_book(visit, book_id, current["challenge_id"])
            challenge = Challenge(
                challenge_id=current["challenge_id"],
                question=question["question"],
                language=question["language"],
                source_viewed=current["source_viewed"],
            )
            return ChallengeGrant(created, challenge)

        result = await bound_action(self._store, ctx, work)
        if isinstance(result, Claim):
            return ChallengeGrant(True, await self.writer.run(ctx, result, deadline))
        return result

    @staticmethod
    def _open_one(visit: Visit, question_id: str) -> sqlite3.Row | None:
        return visit.db.execute(
            "SELECT challenge_id, review_of, source_viewed FROM challenges"
            " WHERE session_id = ? AND question_id = ? AND closed = 0",
            (visit.session_id, question_id),
        ).fetchone()

    @staticmethod
    def _for_review(
        visit: Visit, question_id: str, review_of: str, current: sqlite3.Row | None
    ) -> sqlite3.Row | None:
        """The open question to use for this review, or None to start a new one."""
        if current and current["review_of"] == review_of:
            return current
        latest = visit.db.execute(
            "SELECT attempts.challenge_id, attempts.result, reviews.due_at"
            " FROM reviews JOIN attempts USING (attempt_id)"
            " WHERE reviews.session_id = ? AND reviews.question_id = ?",
            (visit.session_id, question_id),
        ).fetchone()
        if latest is None or latest["challenge_id"] != review_of or latest["due_at"] is None:
            raise ServiceError("review_not_due")
        if latest["due_at"] > visit.now:
            raise ServiceError("review_not_due")
        if current is None or current["challenge_id"] != review_of:
            return current
        if latest["result"] == "uncertain":
            return current
        if being_checked(visit, question_id):
            raise ServiceError("in_progress")
        update_challenge(visit, review_of, closed=True)
        return None

    async def reveal_answer(self, ctx: Context, challenge_id: str) -> Answer:
        def work(visit: Visit) -> Answer:
            challenge = find_challenge(visit, challenge_id)
            previous = bind(visit, "reveal", challenge_id, book_id=challenge["book_id"], page=challenge["page"])
            if previous and previous["result"]:
                return _answer(visit, challenge)
            check_busy(visit, challenge["book_id"], challenge["page"])
            if being_checked(visit, challenge["question_id"]):
                raise ServiceError("in_progress")
            answer = _answer(visit, challenge)
            if not challenge["closed"]:
                update_challenge(visit, challenge_id, source_viewed=True)
                visit.renew()
            # Questions are immutable. A replay needs only the ID, not another copy of the answer.
            finish(visit, challenge_id)
            return answer

        return await bound_action(self._store, ctx, work)

    async def mark_source_viewed(self, ctx: Context, challenge_id: str) -> SourceView:
        def work(visit: Visit) -> SourceView:
            challenge = find_challenge(visit, challenge_id)
            check_busy(visit, challenge["book_id"], challenge["page"])
            if challenge["source_viewed"]:
                return SourceView()
            if challenge["closed"]:
                raise ServiceError("challenge_closed")
            if being_checked(visit, challenge["question_id"]):
                raise ServiceError("in_progress")
            update_challenge(visit, challenge_id, source_viewed=True)
            visit.renew()
            return SourceView()

        return await self._store.visit(ctx, work)
