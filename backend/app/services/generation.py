"""Short claims prevent duplicate work. No database lock spans a model call."""
import asyncio
import logging
import secrets
import time
from dataclasses import dataclass

import httpx

from ..core.errors import ServiceError
from ..core.settings import ConfigurationError, load_sarvam_api_key
from ..integrations.sarvam.assessment import AssessmentError
from ..integrations.sarvam.generation import generate_question
from ..intelligence.generation import Generation, QuestionRejected, QuestionRule, practice_generate
from ..schemas.records import Challenge, Page
from .chapter_state import finish, require_chapter, require_live, select_book
from .prepared import persist, segments_for
from .reading import find_page
from .usage import reserve

log = logging.getLogger("smriti.generation")


@dataclass(frozen=True, repr=False)
class Claim:
    page: Page
    segments: tuple[str, ...]
    revision: tuple
    token: str
    parent: str | None
    previous: str | None


def claim(v, page, parent=None):
    revision = require_chapter(v)
    token = secrets.token_urlsafe(16)
    previous = None
    if parent:
        previous = v.db.execute(
            "SELECT question FROM challenges JOIN questions USING(question_id) WHERE challenge_id=?"
            " AND session_id=? AND NOT closed AND current", (parent, v.session_id),
        ).fetchone()[0]
    v.db.execute("UPDATE chapter_actions SET token=?,lease=? WHERE session_id=? AND activity_id=?",
                 (token, v.now+30_000_000, v.session_id, v.activity_id))
    return Claim(page, segments_for(v, page), revision, token, parent, previous)


class Writer:
    def __init__(self, store, generate, offline):
        if offline and generate is generate_question:
            raise ValueError("The offline demo requires a local generator")
        self.store = store
        self.generate = generate or (practice_generate if offline else generate_question)
        self.offline = offline

    async def run(self, ctx, job, deadline):
        page = job.page

        def remaining():
            seconds = deadline-time.monotonic()
            if seconds <= 0:
                raise ServiceError("generation_timeout")
            return seconds

        def guard(v):
            current = find_page(v, page.book_id, page.page)
            if require_chapter(v) != job.revision:
                raise ServiceError("consent_required")
            if not self.offline:
                require_live()
            if not v.db.execute("SELECT 1 FROM chapter_actions WHERE session_id=? AND activity_id=?"
                                " AND token=? AND lease>?", (v.session_id, v.activity_id, job.token, v.now)).fetchone():
                raise ServiceError("generation_timeout")
            if current != page or segments_for(v, current) != job.segments:
                raise ServiceError("unavailable")
            target = v.db.execute(
                "SELECT c.challenge_id,q.question,c.source_viewed,q.question_id FROM questions q"
                " LEFT JOIN challenges c ON c.question_id=q.question_id AND NOT c.closed AND c.session_id=?"
                " WHERE q.book_id=? AND q.page=? AND current", (v.session_id, page.book_id, page.page),
            ).fetchone()
            if (job.parent is None) != (target is None) or (
                target and tuple(target)[:2] != (job.parent, job.previous)
            ):
                raise ServiceError("challenge_closed")
            remaining()
            return target

        def authorize(v):
            guard(v)
            key = load_sarvam_api_key() if self.generate is generate_question else None
            if not self.offline:
                reserve(v)
            v.db.execute("UPDATE chapter_actions SET dispatched=1 WHERE token=?", (job.token,))
            return key

        def save(v):
            old = guard(v)
            assisted = False
            if old:
                assisted = bool(old["source_viewed"])
                v.db.execute("UPDATE challenges SET closed=1 WHERE challenge_id=?", (job.parent,))
                v.db.execute("UPDATE questions SET current=0 WHERE question_id=?", (old["question_id"],))
            qid = persist(v, page, job.segments, generated, job.previous)
            cid = secrets.token_urlsafe(16)
            v.db.execute("INSERT INTO challenges(challenge_id,session_id,question_id,source_viewed)"
                         " VALUES(?,?,?,?)", (cid, v.session_id, qid, assisted))
            finish(v, cid)
            select_book(v, page.book_id, cid)
            remaining()
            return Challenge(challenge_id=cid, question=generated.question, language=generated.language,
                             source_viewed=assisted)

        try:
            key = await self.store.visit(ctx, authorize)
            async with asyncio.timeout(remaining()):
                kwargs = {} if key is None else dict(api_key=key, transport=httpx.AsyncHTTPTransport(retries=0))
                raw = await self.generate(job.segments, job.previous, remaining(), **kwargs)
                generated = Generation.model_validate(raw.model_dump() if isinstance(raw, Generation) else raw)
            return await self.store.visit(ctx, save)
        except AssessmentError as exc:
            if exc.code == "no_question":
                log.warning(QuestionRule.SHAPE.value)
            error = ServiceError(exc.code, exc.retry_after)
        except TimeoutError:
            error = ServiceError("generation_timeout")
        except ValueError as exc:
            # Never interpolate provider output, exception messages or student data.
            rule = exc.rule if isinstance(exc, QuestionRejected) else QuestionRule.SHAPE
            log.warning(rule.value)
            error = ServiceError("no_question")
        except ServiceError as exc:
            error = exc
        except (ConfigurationError, httpx.RequestError):
            error = ServiceError("unavailable")
        except Exception:
            error = ServiceError("internal_error")

        # Keep dispatched failures sticky, including after restart. Never release another lease.
        def release(db, now):
            db.execute("UPDATE chapter_actions SET lease=NULL,token=NULL,error=CASE WHEN dispatched THEN ? END,"
                       " delay=? WHERE session_id=? AND token=?", (error.code, error.retry_after, ctx.session_id, job.token))
        await self.store.run(release, write=True)
        raise error from None
