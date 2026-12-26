"""Reserve a provider call inside the final pre-dispatch write transaction."""
import os

from ..core.errors import ServiceError
from .store import Visit

_SECOND = 1_000_000
_DAY = 86_400 * _SECOND
_IST = 19_800 * _SECOND


def _limit(name: str, default: int) -> int:
    value = os.environ.get(name, str(default))
    if not (value.isascii() and value.isdecimal() and len(value) <= 7):
        raise ServiceError("unavailable")
    return int(value)


def reserve(visit: Visit, count: int = 1) -> None:
    """Charge before releasing the write lock. A timeout may still be billed."""
    day, elapsed = divmod(visit.now + _IST, _DAY)
    guest = _limit("SMRITI_SESSION_DAILY_REQUESTS", 20)
    total = _limit("SMRITI_APP_DAILY_REQUESTS", 200)
    usage = visit.db.execute(
        "SELECT requests FROM session_usage WHERE session_id=? AND day=?",
        (visit.session_id, day),
    ).fetchone()
    shared = visit.db.execute("SELECT requests FROM app_usage WHERE day=?", (day,)).fetchone()
    personal = (usage[0] if usage else 0) + count
    combined = (shared[0] if shared else 0) + count
    if personal > guest or combined > total:
        raise ServiceError("rate_limited", (_DAY - elapsed + _SECOND - 1) // _SECOND)
    visit.db.execute(
        "INSERT INTO session_usage VALUES (?, ?, ?) ON CONFLICT(session_id) DO UPDATE"
        " SET day=excluded.day, requests=excluded.requests",
        (visit.session_id, day, personal),
    )
    visit.db.execute(
        "INSERT INTO app_usage VALUES (1, ?, ?) ON CONFLICT(singleton) DO UPDATE"
        " SET day=excluded.day, requests=excluded.requests",
        (day, combined),
    )
