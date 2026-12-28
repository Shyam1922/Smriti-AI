"""Read the latest marks and optionally summarize verified evidence."""
import secrets
import time

from ..core.errors import ServiceError
from ..core.settings import ConfigurationError, load_sarvam_api_key
from ..database.sample_book import BOOK_ID
from ..integrations.sarvam.summary import summarize
from ..schemas.assessment import FEEDBACK_LANGUAGES
from ..schemas.records import Feedback, Missed, MissedIdea, MissedItem
from .chapter_state import bind, fingerprint, owned, permissions, require_live, select_book
from .evidence import verify
from .usage import reserve

# reviews points to the latest saved attempt, including uncertainty and timestamp ties.
_LATEST = """
    FROM reviews r JOIN attempts a ON a.attempt_id=r.attempt_id
    JOIN questions q ON q.question_id=r.question_id
"""
_MISSED = "json_extract(i.value, '$.status') IN ('missing','contradicted')"


def counts(v):
    return dict(v.db.execute(
        "SELECT q.book_id, count(*) " + _LATEST +
        " JOIN json_each(a.feedback_json, '$.ideas') i WHERE r.session_id=? AND " + _MISSED +
        " GROUP BY q.book_id", (v.session_id,),
    ))


def _read(v, book_id):
    # Import here because the reader uses the library to choose the opening book.
    from .challenges import required_ideas
    from .reading import find_page

    owned(v, book_id)
    items = []
    rows = v.db.execute(
        "SELECT q.*, a.feedback_json " + _LATEST +
        " WHERE r.session_id=? AND q.book_id=? AND EXISTS"
        " (SELECT 1 FROM json_each(a.feedback_json, '$.ideas') i WHERE " + _MISSED +
        ") ORDER BY q.page,q.question_id", (v.session_id, book_id),
    )
    for row in rows:
        qid = row["question_id"]
        feedback = Feedback.model_validate_json(row["feedback_json"])
        required = required_ideas(v.db, qid)
        checked = verify(find_page(v, book_id, row["page"]), required)
        evidence = {i.idea_id: e for i, e in zip(required, checked, strict=True)}
        ideas = tuple(
            MissedIdea(idea_id=i.idea_id, status=i.status,
                       evidence=i.evidence if i.evidence == evidence.get(i.idea_id) else None)
            for i in feedback.ideas if i.status in ("missing", "contradicted")
        )
        items.append(MissedItem(page=row["page"], question=row["question"],
                                question_language=row["language"], ideas=ideas))
        v.db.execute("UPDATE challenges SET source_viewed=1 WHERE session_id=? AND question_id=?"
                     " AND NOT closed AND NOT source_viewed", (v.session_id, qid))
    return Missed(book_id=book_id, items=items, summary=None, summary_language=None)


def _permission(v, book_id):
    if not v.may_assess:
        return None
    allowed, revision, text_revision, _ = permissions(v)
    if book_id != BOOK_ID:
        if not allowed:
            return None
        try:
            require_live()
        except ServiceError:
            return None
        return revision, text_revision
    return (text_revision,)


def _with_text(report, language, text):
    return report.model_copy(update={"summary": text, "summary_language": language})


_KEY = "session_id=? AND book_id=? AND language=? AND list_digest=?"


async def open_missed(store, ctx, book_id, language, enabled):
    if language not in FEEDBACK_LANGUAGES:
        raise ServiceError("invalid_input")
    deadline = min(ctx.deadline, time.monotonic() + 20)
    token = secrets.token_urlsafe(16)

    def prepare(v):
        owned(v, book_id)
        replay = bind(v, "missed", book_id, language, book_id=book_id)
        report = _read(v, book_id)
        select_book(v, book_id)
        revision = _permission(v, book_id)
        if not enabled or revision is None or not report.items:
            return report
        key = (v.session_id, book_id, language, fingerprint(report.model_dump()))
        cached = v.db.execute("SELECT summary,lease FROM missed_summaries WHERE " + _KEY, key).fetchone()
        if cached:
            if cached["summary"]:
                return _with_text(report, language, cached["summary"])
            if cached["lease"] > v.now:
                return report
        if replay or time.monotonic() >= deadline:
            return report
        excerpts = [idea.evidence.excerpt for item in report.items for idea in item.ideas if idea.evidence][:12]
        if not excerpts:
            return report
        try:
            api_key = load_sarvam_api_key()
            reserve(v)
        except (ConfigurationError, ServiceError):
            return report
        # Serialize duplicate dispatches without holding a write lock over the network.
        v.db.execute("INSERT OR REPLACE INTO missed_summaries"
                     " (session_id,book_id,language,list_digest,token,lease) VALUES(?,?,?,?,?,?)",
                     (*key, token, v.now + 30_000_000))
        return report, key, revision, excerpts, api_key

    job = await store.visit(ctx, prepare)
    if isinstance(job, Missed):
        return job
    original, key, revision, excerpts, api_key = job
    text = await summarize(excerpts, language, api_key, deadline - time.monotonic())

    def finish(v):
        current = _read(v, book_id)
        if (text and time.monotonic() < deadline and current == original
                and _permission(v, book_id) == revision):
            saved = v.db.execute("UPDATE missed_summaries SET summary=?,token=NULL,lease=NULL WHERE "
                                 + _KEY + " AND token=? AND lease>?", (text, *key, token, v.now))
            if saved.rowcount:
                return _with_text(current, language, text)
        v.db.execute("DELETE FROM missed_summaries WHERE " + _KEY + " AND token=?", (*key, token))
        return current

    return await store.visit(ctx, finish)
