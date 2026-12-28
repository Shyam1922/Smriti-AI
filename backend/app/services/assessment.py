"""Checks an answer once, even if it is sent twice, and plans the next review."""
import secrets
import sqlite3
import time
from collections.abc import Awaitable, Callable
from contextlib import suppress
from datetime import timedelta

import httpx
from pydantic import SecretStr

from ..core.errors import ServiceError
from ..core.settings import ConfigurationError, load_sarvam_api_key
from ..database.sample_book import BOOK_ID, matches_checker
from ..integrations.sarvam.assessment import AssessmentError, assess_seed_answer
from ..integrations.sarvam.translation import translate_hint
from ..intelligence.feedback_words import WORDS
from ..intelligence.assessment import assess, assess_chapter, practice_check
from ..schemas.assessment import Assessment, ChapterAnswer, ChapterReply, ModelReply, SeedAnswer
from ..schemas.records import Feedback, IdeaFeedback
from .challenges import being_checked, find_challenge, required_ideas, update_challenge
from .chapter_state import check_busy, require_chapter, require_live
from .evidence import verify
from .prepared import snapshot
from .reading import find_page
from .sessions import FEEDBACK_LANGUAGES
from .store import Context, Store, Visit, from_micros
from .usage import reserve

# Judges one answer within the given seconds. Tests use a made-up one.
Checker = Callable[[SeedAnswer, float], Awaitable[Assessment]]

_SECOND = 1_000_000
# How long one check may hold a question. Longer than the 20 seconds a check can take.
_CLAIM = 30 * _SECOND
_SOON = timedelta(minutes=10) // timedelta(microseconds=1)
_TOMORROW = timedelta(hours=24) // timedelta(microseconds=1)


async def ask_sarvam(answer: SeedAnswer, seconds: float, *, key: SecretStr | None = None) -> Assessment | ChapterReply:
    """Makes one paid request. It never tries again by itself."""
    return await assess_seed_answer(
        answer,
        api_key=key if key is not None else load_sarvam_api_key(),
        transport=httpx.AsyncHTTPTransport(retries=0),
        remaining_seconds=seconds,
    )


async def checking_is_off(_answer: SeedAnswer, _seconds: float) -> Assessment:
    raise ServiceError("unavailable")


def _require_permission(visit: Visit) -> None:
    if not visit.may_assess:
        raise ServiceError("consent_required")


def _next_review(visit: Visit, question_id: str, result: str, assisted: bool) -> int | None:
    if result == "uncertain":
        row = visit.db.execute(
            "SELECT due_at FROM reviews WHERE session_id = ? AND question_id = ?", (visit.session_id, question_id)
        ).fetchone()
        return row and row["due_at"]
    wait = _TOMORROW if result == "complete" and not assisted else _SOON
    return min(visit.now + wait, visit.expires_at)


class AssessmentService:
    def __init__(self, store: Store, check: Checker, *, offline_demo: bool = False, private_check=None):
        if type(offline_demo) is not bool:
            raise TypeError("offline_demo must be a boolean")
        if offline_demo and (check is ask_sarvam or check is checking_is_off):
            raise ValueError("The offline demo requires a local checker")
        if offline_demo and private_check is ask_sarvam:
            raise ValueError("The offline demo requires a local checker")
        self._private = private_check or (practice_check if offline_demo else check)
        self._store = store
        self._check = check
        self._offline_demo = offline_demo

    async def submit_attempt(
        self,
        ctx: Context,
        challenge_id: str,
        client_request_id: str,
        answer: str,
        source_viewed: bool,
        feedback_language: str,
    ) -> Feedback:
        if client_request_id != ctx.activity_id or not answer.strip() or len(answer) > 10_000:
            raise ServiceError("invalid_input")
        sent = (challenge_id, answer, source_viewed, feedback_language)
        claim = secrets.token_urlsafe(16)

        def prepare(v):
            saved = self._claim(v, client_request_id, sent, claim)
            row = find_challenge(v, challenge_id)
            if saved is not None or row["book_id"] == BOOK_ID:
                return saved, None, None
            revision = require_chapter(v, "text")
            return None, snapshot(v, row["question_id"], answer), revision

        saved, private, revision = await self._store.visit(ctx, prepare)
        if saved is not None:
            return Feedback.model_validate_json(saved)
        checker = self._private if private else self._check

        def validate(v):
            question = find_challenge(v, challenge_id)
            if private:
                if require_chapter(v, "text") != revision:
                    raise ServiceError("consent_required")
                if not self._offline_demo:
                    require_live()
                if snapshot(v, question["question_id"], answer) != private:
                    raise ServiceError("unavailable")
                if ctx.deadline <= time.monotonic():
                    raise ServiceError("assessment_timeout")
            elif not matches_checker(v.db, question["question_id"]):
                raise ServiceError("unavailable")

        try:
            def check_dispatch(visit: Visit) -> None:
                _require_permission(visit)
                validate(visit)
                if ctx.deadline <= time.monotonic() or not visit.db.execute(
                    "SELECT 1 FROM submissions WHERE session_id=? AND request_id=?"
                    " AND claim_token=? AND claim_until>?",
                    (visit.session_id, client_request_id, claim, visit.now),
                ).fetchone():
                    raise ServiceError("assessment_timeout")

            def authorize(visit: Visit) -> SecretStr | None:
                check_dispatch(visit)
                if checker is checking_is_off:
                    raise ServiceError("unavailable")
                try:
                    key = load_sarvam_api_key() if checker is ask_sarvam else None
                except ConfigurationError:
                    raise ServiceError("unavailable") from None
                if not self._offline_demo:
                    reserve(visit)
                return key

            key = await self._store.visit(ctx, authorize)
            submission = (private.model_copy(update={"feedback_language": feedback_language}) if private
                          else SeedAnswer(answer=answer, feedback_language=feedback_language))
            judged = await self._ask(submission, ctx.deadline - time.monotonic(), key)

            if (private and key is not None and not self._offline_demo
                    and feedback_language in WORDS and judged.result == "partial"):
                # The local hint is already safe to save. Leave time for the final transaction.
                cutoff = ctx.deadline - 0.5

                def authorize_hint(visit: Visit) -> bool:
                    check_dispatch(visit)
                    if time.monotonic() >= cutoff:
                        return False
                    reserve(visit)
                    return True

                try:
                    allowed = await self._store.visit(ctx, authorize_hint)
                except ServiceError as error:
                    if error.code != "rate_limited":
                        raise
                    allowed = False
                if allowed:
                    hint = next(idea.hint for idea, mark in zip(private.ideas, judged.ideas, strict=True)
                                if mark.status != "covered")
                    translated = await translate_hint(hint, feedback_language, key, cutoff - time.monotonic())
                    if translated:
                        judged = judged.model_copy(update={"hint": translated})

            def commit(v):
                validate(v)
                return self._save(v, client_request_id, claim, judged)

            return await self._store.visit(ctx, commit)
        except Exception:
            # If this fails too, the claim simply runs out.
            with suppress(ServiceError):
                await self._store.run(lambda db, _: self._release(db, claim), write=True)
            raise

    async def _ask(self, answer: SeedAnswer, seconds: float, key: SecretStr | None) -> Assessment:
        try:
            if isinstance(answer, ChapterAnswer):
                reply = (await ask_sarvam(answer, seconds, key=key) if key is not None
                         else await self._private(answer, seconds))
                try:
                    return assess_chapter(answer, ChapterReply.model_validate(reply))
                except ValueError:
                    raise ServiceError("unavailable") from None
            if key is not None:
                return await ask_sarvam(answer, seconds, key=key)
            result = await self._check(answer, seconds)
            if result.language != answer.feedback_language:
                # Older practice checkers render English. Reuse only their judgments.
                reply = ModelReply(ideas=[i.model_dump(exclude={"message"}) for i in result.ideas])
                return assess(reply, answer.feedback_language)
            return result
        except AssessmentError as error:
            raise ServiceError(error.code, error.retry_after) from None
        except ConfigurationError:
            raise ServiceError("unavailable") from None

    @staticmethod
    def _claim(visit: Visit, request_id: str, sent: tuple, claim: str) -> str | None:
        """Reserves the question for this answer, or gives the feedback it already has."""
        challenge_id, _, _, language = sent
        challenge = find_challenge(visit, challenge_id)
        question_id = challenge["question_id"]
        visit.check_id()
        earlier = visit.db.execute(
            "SELECT challenge_id, answer, source_viewed, feedback_language, state FROM submissions"
            " WHERE session_id = ? AND request_id = ?",
            (visit.session_id, request_id),
        ).fetchone()
        if earlier is not None:
            if tuple(earlier)[:4] != sent:
                raise ServiceError("request_conflict")
            if earlier["state"] == "saved":
                return visit.db.execute(
                    "SELECT feedback_json FROM attempts WHERE session_id = ? AND request_id = ?",
                    (visit.session_id, request_id),
                ).fetchone()["feedback_json"]
        _require_permission(visit)
        if language not in FEEDBACK_LANGUAGES:
            raise ServiceError("invalid_input")
        if challenge["closed"]:
            raise ServiceError("challenge_closed")
        check_busy(visit, challenge["book_id"], challenge["page"])
        if being_checked(visit, question_id):
            raise ServiceError("in_progress")
        until = visit.now + _CLAIM
        if earlier is None:
            visit.db.execute(
                "INSERT INTO submissions (session_id, request_id, question_id, challenge_id, answer, source_viewed,"
                " feedback_language, state, claim_token, claim_until) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)",
                (visit.session_id, request_id, question_id, *sent, claim, until),
            )
        else:
            visit.db.execute(
                "UPDATE submissions SET state = 'pending', claim_token = ?, claim_until = ?"
                " WHERE session_id = ? AND request_id = ?",
                (claim, until, visit.session_id, request_id),
            )
        return None

    @staticmethod
    def _release(db: sqlite3.Connection, claim: str) -> None:
        """Lets the same answer be sent again. The answer itself stays fixed."""
        db.execute(
            "UPDATE submissions SET state = 'failed', claim_token = NULL, claim_until = NULL WHERE claim_token = ?",
            (claim,),
        )

    @staticmethod
    def _save(visit: Visit, request_id: str, claim: str, judged: Assessment) -> Feedback:
        """Saves the grade, the schedule and the session's new end together, or none of them."""
        _require_permission(visit)
        submission = visit.db.execute(
            "SELECT challenge_id, source_viewed FROM submissions"
            " WHERE session_id = ? AND request_id = ? AND claim_token = ? AND claim_until > ?",
            (visit.session_id, request_id, claim, visit.now),
        ).fetchone()
        if submission is None:
            raise ServiceError("assessment_timeout")  # this check took too long and lost its place
        challenge = find_challenge(visit, submission["challenge_id"])
        question_id = challenge["question_id"]
        page = find_page(visit, challenge["book_id"], challenge["page"])
        if challenge["book_id"] == BOOK_ID and not matches_checker(visit.db, question_id):
            raise ServiceError("unavailable")
        required = required_ideas(visit.db, question_id)
        judgments = {idea.idea_id: idea for idea in judged.ideas}
        if len(judged.ideas) != len(required) or judgments.keys() != {idea.idea_id for idea in required}:
            raise ServiceError("unavailable")

        visit.db.execute(
            "UPDATE submissions SET state = 'saved', claim_token = NULL, claim_until = NULL"
            " WHERE session_id = ? AND request_id = ?",
            (visit.session_id, request_id),
        )
        visit.renew()
        assisted = bool(challenge["source_viewed"] or submission["source_viewed"])
        due_at = _next_review(visit, question_id, judged.result, assisted)
        feedback = Feedback(
            attempt_id=secrets.token_urlsafe(16),
            challenge_id=challenge["challenge_id"],
            language=judged.language,
            result=judged.result,
            ideas=[
                IdeaFeedback(**judgments[idea.idea_id].model_dump(), evidence=evidence)
                for idea, evidence in zip(required, verify(page, required), strict=True)
            ],
            hint=judged.hint,
            retry_allowed=judged.retry_allowed,
            assessed_at=from_micros(visit.now),
            next_review_at=None if due_at is None else from_micros(due_at),
        )
        visit.db.execute(
            "INSERT INTO attempts (attempt_id, session_id, request_id, question_id, challenge_id, assisted,"
            " assessed_at, result, feedback_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (feedback.attempt_id, visit.session_id, request_id, question_id, feedback.challenge_id, assisted,
             visit.now, feedback.result, feedback.model_dump_json()),
        )
        update_challenge(
            visit, feedback.challenge_id, source_viewed=assisted, closed=feedback.result == "complete"
        )
        visit.db.execute(
            "INSERT INTO reviews (session_id, question_id, attempt_id, due_at) VALUES (?, ?, ?, ?)"
            " ON CONFLICT (session_id, question_id) DO UPDATE"
            " SET attempt_id = excluded.attempt_id, due_at = excluded.due_at",
            (visit.session_id, question_id, feedback.attempt_id, due_at),
        )
        return feedback
