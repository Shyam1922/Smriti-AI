"""Guest sessions: start, permissions, expiry and deletion."""
import hashlib
import secrets
import sqlite3
import time
from dataclasses import dataclass, field

from ..core.errors import ServiceError
from ..schemas.assessment import FEEDBACK_LANGUAGES
from ..schemas.records import ChapterConsent, Consent, SessionInfo
from .chapter_state import bind, bound_action, finish, permissions
from .store import SESSION_LIFE, Context, Store, Visit, from_micros

# Seconds for a whole request, set by the longest step, checking an answer.
_REQUEST_BUDGET = 20


@dataclass(frozen=True)
class SessionGrant:
    token: str = field(repr=False)
    created: bool
    session: SessionInfo


def _digest(token: str) -> bytes:
    """The database keeps only this, so a copy of it can't be used to sign in as a student."""
    return hashlib.sha256(token.encode()).digest()


def _find(db: sqlite3.Connection, cookie: str | None, now: int) -> sqlite3.Row | None:
    if not cookie:
        return None
    return db.execute(
        "SELECT session_id, expires_at, text_assessment, speech FROM sessions"
        " WHERE token_digest = ? AND expires_at > ?",
        (_digest(cookie), now),
    ).fetchone()


def _consent(row: sqlite3.Row) -> Consent | None:
    if row["text_assessment"] is None:
        return None
    return Consent(text_assessment=row["text_assessment"], speech=row["speech"])


def _delete(db: sqlite3.Connection, where: str, value: bytes | int) -> list[str]:
    """The database also removes everything that belongs to the session."""
    db.execute("PRAGMA secure_delete = ON")  # overwrite the old data in the file too
    rows = db.execute(f"DELETE FROM sessions WHERE {where} RETURNING session_id", (value,))
    return [row[0] for row in rows]


class SessionService:
    def __init__(self, store: Store, *, scans: bool = False):
        self._store = store
        self._scans = scans

    async def start(self, cookie: str | None) -> SessionGrant:
        def work(db: sqlite3.Connection, now: int) -> SessionGrant:
            row = _find(db, cookie, now)
            if row is not None:
                return self._grant(cookie, False, row["expires_at"], _consent(row))
            token = secrets.token_urlsafe(32)
            expires_at = now + SESSION_LIFE
            db.execute(
                "INSERT INTO sessions (session_id, token_digest, created_at, expires_at) VALUES (?, ?, ?, ?)",
                (secrets.token_urlsafe(16), _digest(token), now, expires_at),
            )
            return self._grant(token, True, expires_at, None)

        return await self._store.run(work, write=True)

    def _grant(self, token: str, created: bool, expires_at: int, consent: Consent | None) -> SessionGrant:
        info = SessionInfo(
            expires_at=from_micros(expires_at), consent=consent, feedback_languages=FEEDBACK_LANGUAGES,
            scans=self._scans,
        )
        return SessionGrant(token, created, info)

    async def resolve(self, cookie: str | None, activity_id: str | None) -> Context:
        deadline = time.monotonic() + _REQUEST_BUDGET
        row = await self._store.run(lambda db, now: _find(db, cookie, now), write=False)
        if row is None:
            raise ServiceError("session_expired")
        return Context(row["session_id"], from_micros(row["expires_at"]), _consent(row), activity_id, deadline)

    async def set_consent(self, ctx: Context, text_assessment: bool, speech: bool) -> Consent:
        def work(visit: Visit) -> Consent:
            visit.db.execute(
                "UPDATE sessions SET text_assessment = ?, speech = ? WHERE session_id = ?",
                (text_assessment, speech, visit.session_id),
            )
            visit.renew()
            return Consent(text_assessment=text_assessment, speech=speech)

        ctx.consent = await self._store.visit(ctx, work)
        if not speech:
            self._store.forget_voice(ctx.session_id)
        return ctx.consent

    async def set_chapter_consent(self, ctx: Context, chapter_processing: bool) -> ChapterConsent:
        if type(chapter_processing) is not bool:
            raise ServiceError("invalid_input")

        def work(v):
            previous = bind(v, "consent", chapter_processing)
            current, revision, *_ = permissions(v)
            if previous:
                if previous["result"] != str(revision):
                    raise ServiceError("request_conflict")
            elif current != chapter_processing:
                v.db.execute(
                    "INSERT INTO chapter_settings(session_id,allowed,revision) VALUES(?,?,1)"
                    " ON CONFLICT(session_id) DO UPDATE SET allowed=excluded.allowed,revision=revision+1",
                    (v.session_id, chapter_processing),
                )
                revision += 1
                v.renew()
            finish(v, str(revision))
            if not chapter_processing:
                return [r[0] for r in v.db.execute(
                    "DELETE FROM voice_requests WHERE session_id=? AND book_id IS NOT NULL RETURNING token",
                    (v.session_id,))]
            return []

        for token in await bound_action(self._store, ctx, work):
            self._store.forget_voice(ctx.session_id, token)
        return ChapterConsent(chapter_processing=chapter_processing)

    async def delete_session(self, cookie: str | None) -> None:
        if cookie:
            deleted = await self._store.run(lambda db, _: _delete(db, "token_digest = ?", _digest(cookie)), write=True)
            for session in deleted:
                self._store.forget_voice(session)

    async def delete_expired(self) -> None:
        """Run this regularly, because most students won't come back after their session ends."""
        deleted = await self._store.run(lambda db, now: _delete(db, "expires_at <= ?", now), write=True)
        for session in deleted:
            self._store.forget_voice(session)
