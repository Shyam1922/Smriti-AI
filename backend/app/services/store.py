"""Runs each piece of work in one short database transaction, for one student at a time."""
import asyncio
import sqlite3
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

from ..core.errors import ServiceError
from ..database.sqlite import transaction
from ..schemas.records import Consent

_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)
_MICROSECOND = timedelta(microseconds=1)
# The database keeps times as microseconds.
SESSION_LIFE = timedelta(days=14) // _MICROSECOND


def to_micros(time: datetime) -> int:
    return (time - _EPOCH) // _MICROSECOND


def from_micros(value: int) -> datetime:
    return _EPOCH + value * _MICROSECOND


@dataclass
class Context:
    """One request by one student."""

    session_id: str = field(repr=False)
    expires_at: datetime
    consent: Consent | None
    activity_id: str | None
    deadline: float  # on the time.monotonic() clock


@dataclass
class Visit:
    """An active session inside an open transaction."""

    db: sqlite3.Connection
    session_id: str
    activity_id: str | None
    now: int
    expires_at: int
    may_assess: bool
    renewed: bool = False

    def renew(self) -> None:
        """Call after a successful action. The same action never counts twice."""
        if self.activity_id is None:
            return
        added = self.db.execute(
            "INSERT INTO activity_ids (session_id, activity_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
            (self.session_id, self.activity_id),
        ).rowcount
        if added:
            self.expires_at = max(self.expires_at, self.now + SESSION_LIFE)
            self.renewed = True
            self.db.execute(
                "UPDATE sessions SET expires_at = ? WHERE session_id = ?", (self.expires_at, self.session_id)
            )


class Store:
    def __init__(self, path: Path, now: Callable[[], datetime]):
        self._path = path
        self._now = now

    async def run[T](self, work: Callable[[sqlite3.Connection, int], T], *, write: bool) -> T:
        def job() -> T:
            try:
                with transaction(self._path, write=write) as db:
                    # Read the clock after any wait for the lock.
                    return work(db, to_micros(self._now()))
            except sqlite3.OperationalError as error:
                if error.sqlite_errorcode & 0xFF == sqlite3.SQLITE_BUSY:
                    raise ServiceError("unavailable") from None
                raise

        return await asyncio.to_thread(job)

    async def visit[T](self, ctx: Context, work: Callable[[Visit], T], *, write: bool = True) -> T:
        """Checks that the session is still active each time, then does the work."""

        def job(db: sqlite3.Connection, now: int) -> tuple[T, Visit]:
            row = db.execute(
                "SELECT expires_at, text_assessment FROM sessions WHERE session_id = ? AND expires_at > ?",
                (ctx.session_id, now),
            ).fetchone()
            if row is None:
                raise ServiceError("session_expired")
            visit = Visit(db, ctx.session_id, ctx.activity_id, now, row["expires_at"], bool(row["text_assessment"]))
            return work(visit), visit

        result, visit = await self.run(job, write=write)
        if visit.renewed:
            ctx.expires_at = from_micros(visit.expires_at)
        return result
