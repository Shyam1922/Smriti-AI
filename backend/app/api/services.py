"""What the routes need from the services, as signed in the v0.3, v0.4, v0.9 and v0.10 contracts.

The real ones are in backend/app/services. Tests use stand-ins with the same methods.
"""
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

from pydantic import BaseModel


class Context(Protocol):
    """One request by one student. A service that renews the session moves `expires_at`."""

    expires_at: datetime
    deadline: float  # when the reply must be ready, on the time.monotonic() clock


class SessionInfo(Protocol):
    expires_at: datetime

    def model_dump_json(self) -> str: ...


class SessionGrant(Protocol):
    token: str  # private: only ever sent as the cookie
    created: bool
    session: SessionInfo


class ChallengeGrant(Protocol):
    created: bool
    challenge: BaseModel


class BookGrant(Protocol):
    created: bool
    book: BaseModel


@dataclass(frozen=True)
class AudioInput:
    """A recording as it arrived. Its declared media type may be wrong."""

    data: bytes = field(repr=False)  # a voice is private, so it never shows up in a log
    media_type: str


class AudioOutput(Protocol):
    data: bytes
    media_type: str


class SessionService(Protocol):
    async def start(self, cookie: str | None) -> SessionGrant: ...
    async def resolve(self, cookie: str | None, activity_id: str | None) -> Context: ...
    async def set_consent(self, ctx: Context, text_assessment: bool, speech: bool) -> BaseModel: ...
    async def set_chapter_consent(self, ctx: Context, chapter_processing: bool) -> BaseModel: ...
    async def delete_session(self, cookie: str | None) -> None: ...


class BookService(Protocol):
    async def list_books(self, ctx: Context) -> BaseModel: ...
    async def add_book(self, ctx: Context, client_request_id: str, title: str, text: str) -> BookGrant: ...
    async def delete_book(self, ctx: Context, book_id: str) -> None: ...
    async def open_missed(self, ctx: Context, book_id: str, language: str) -> BaseModel: ...


class ReadingService(Protocol):
    async def open_reader(self, ctx: Context) -> BaseModel: ...
    async def read_page(self, ctx: Context, book_id: str, page: int) -> BaseModel: ...
    async def save_bookmark(self, ctx: Context, book_id: str, page: int) -> BaseModel: ...


class ChallengeService(Protocol):
    async def create_challenge(
        self, ctx: Context, book_id: str, page: int, review_of: str | None
    ) -> ChallengeGrant: ...
    async def mark_source_viewed(self, ctx: Context, challenge_id: str) -> BaseModel: ...
    async def replace_challenge(self, ctx: Context, challenge_id: str) -> ChallengeGrant: ...
    async def reveal_answer(self, ctx: Context, challenge_id: str) -> BaseModel: ...


class AssessmentService(Protocol):
    async def submit_attempt(
        self,
        ctx: Context,
        challenge_id: str,
        client_request_id: str,
        answer: str,
        source_viewed: bool,
        feedback_language: str,
    ) -> BaseModel: ...


class SpeechService(Protocol):
    async def transcribe(self, ctx: Context, audio: AudioInput) -> BaseModel: ...
    async def synthesize(self, ctx: Context, attempt_id: str) -> AudioOutput: ...
    async def read_question(self, ctx: Context, challenge_id: str, language: str) -> BaseModel: ...


class ScanService(Protocol):
    async def read_page(self, ctx: Context, language: str, image: bytes) -> BaseModel: ...


class ReviewService(Protocol):
    async def due_reviews(self, ctx: Context) -> BaseModel: ...


class Services(Protocol):
    sessions: SessionService
    books: BookService
    reading: ReadingService
    challenges: ChallengeService
    assessment: AssessmentService
    speech: SpeechService | None  # None, or missing, while voice is not available
    scans: ScanService | None  # None, or missing, while scanned pages can't be read
    reviews: ReviewService


# Opened for each request and closed before the reply is sent.
OpenServices = Callable[[], AbstractAsyncContextManager[Services]]
