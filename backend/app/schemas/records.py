"""The replies in contracts/data-contract.md, v0.3."""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from .assessment import Status


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Consent(Record):
    text_assessment: bool
    speech: bool


class SessionInfo(Record):
    expires_at: datetime
    consent: Consent | None
    feedback_languages: tuple[str, ...]


class Book(Record):
    book_id: str
    title: str
    language: str
    total_pages: int


class Page(Record):
    book_id: str
    page: int
    total_pages: int
    language: str
    text: str
    recall_available: bool


class Bookmark(Record):
    book_id: str
    page: int


class DueReview(Record):
    challenge_id: str
    book_id: str
    page: int
    due_at: datetime


class ReviewSummary(Record):
    due_reviews: tuple[DueReview, ...]
    next_review_at: datetime | None


class Challenge(Record):
    challenge_id: str
    question: str
    language: str
    source_viewed: bool


class OpenChallenge(Challenge):
    book_id: str
    page: int


class Opening(ReviewSummary):
    book: Book
    bookmark: Bookmark | None
    open_challenge: OpenChallenge | None


class SourceView(Record):
    source_viewed: Literal[True] = True


class Transcript(Record):
    text: str = Field(repr=False, min_length=1, max_length=2000)
    language: str


class Evidence(Record):
    page: int
    start: int
    end: int
    excerpt: str


class IdeaFeedback(Record):
    idea_id: str
    status: Status
    message: str
    evidence: Evidence | None


class Feedback(Record):
    attempt_id: str
    challenge_id: str
    language: str
    result: Literal["complete", "partial", "uncertain"]
    ideas: tuple[IdeaFeedback, ...]
    hint: str | None
    retry_allowed: bool
    assessed_at: datetime
    next_review_at: datetime | None
