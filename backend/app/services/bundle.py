"""All the services together, for the web app to open on each request."""
import os
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path

from ..integrations.sarvam.speech import SarvamSpeech
from .assessment import AssessmentService, Checker, ask_sarvam
from .books import BookService, Splitter
from .challenges import ChallengeService
from .reading import ReadingService
from .reviews import ReviewService
from .scans import ScanService, scans_enabled
from .sessions import SessionService
from .speech import SpeechService
from .store import Store


class Services:
    """Expects a database that has been migrated and has a book."""

    def __init__(
        self, path: Path, check: Checker, now: Callable[[], datetime] = lambda: datetime.now(UTC),
        *, offline_demo: bool = False, split_pages: Splitter | None = None,
        generate=None, private_check=None,
    ):
        """Use offline_demo only with a trusted local checker and a disposable database."""
        store = Store(path, now)
        self.books = BookService(store, split_pages, summaries=not offline_demo and check is ask_sarvam)
        self.scans = ScanService(store) if not offline_demo and scans_enabled() else None
        self.sessions = SessionService(store, scans=self.scans is not None)
        self.reading = ReadingService(store)
        self.challenges = ChallengeService(store, generate=generate, offline_demo=offline_demo)
        self.assessment = AssessmentService(store, check, offline_demo=offline_demo, private_check=private_check)
        self.reviews = ReviewService(store)
        live = not offline_demo and os.environ.get("SMRITI_LIVE_SPEECH") == "1"
        voice = SarvamSpeech() if live else None
        self.speech = SpeechService(store, voice)

    @asynccontextmanager
    async def open(self) -> AsyncIterator["Services"]:
        """Nothing stays open between database transactions, so there is nothing to close."""
        yield self
