"""All the services together, for the web app to open on each request."""
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path

from .assessment import AssessmentService, Checker
from .challenges import ChallengeService
from .reading import ReadingService
from .reviews import ReviewService
from .sessions import SessionService
from .store import Store


class Services:
    """Expects a database that has been migrated and has a book."""

    def __init__(self, path: Path, check: Checker, now: Callable[[], datetime] = lambda: datetime.now(UTC)):
        store = Store(path, now)
        self.sessions = SessionService(store)
        self.reading = ReadingService(store)
        self.challenges = ChallengeService(store)
        self.assessment = AssessmentService(store, check)
        self.reviews = ReviewService(store)

    @asynccontextmanager
    async def open(self) -> AsyncIterator["Services"]:
        """Nothing stays open between database transactions, so there is nothing to close."""
        yield self
