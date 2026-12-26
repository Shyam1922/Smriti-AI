"""What the routes need from the services, as signed in contracts/service-contract.md, v0.3.

The real ones are in backend/app/services. Tests use stand-ins with the same methods.
Speech is left out until its routes are built.
"""
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from datetime import datetime
from typing import Protocol

from pydantic import BaseModel


class Context(Protocol):
    """One request by one student. A service that renews the session moves `expires_at`."""

    expires_at: datetime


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


class SessionService(Protocol):
    async def start(self, cookie: str | None) -> SessionGrant: ...
    async def resolve(self, cookie: str | None, activity_id: str | None) -> Context: ...
    async def set_consent(self, ctx: Context, text_assessment: bool, speech: bool) -> BaseModel: ...
    async def delete_session(self, cookie: str | None) -> None: ...


class ReadingService(Protocol):
    async def open_reader(self, ctx: Context) -> BaseModel: ...
    async def read_page(self, ctx: Context, book_id: str, page: int) -> BaseModel: ...
    async def save_bookmark(self, ctx: Context, book_id: str, page: int) -> BaseModel: ...


class ChallengeService(Protocol):
    async def create_challenge(
        self, ctx: Context, book_id: str, page: int, review_of: str | None
    ) -> ChallengeGrant: ...
    async def mark_source_viewed(self, ctx: Context, challenge_id: str) -> BaseModel: ...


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


class ReviewService(Protocol):
    async def due_reviews(self, ctx: Context) -> BaseModel: ...


class Services(Protocol):
    sessions: SessionService
    reading: ReadingService
    challenges: ChallengeService
    assessment: AssessmentService
    reviews: ReviewService


# Opened for each request and closed before the reply is sent.
OpenServices = Callable[[], AbstractAsyncContextManager[Services]]
