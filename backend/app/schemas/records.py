"""The replies in contracts/data-contract.md, v0.3 and v0.4."""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator

from .assessment import FeedbackLanguage, Status


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Consent(Record):
    text_assessment: bool
    speech: bool


class SessionInfo(Record):
    expires_at: datetime
    consent: Consent | None
    feedback_languages: tuple[str, ...]
    scans: bool = False


class ScanPage(Record):
    text: str = Field(repr=False)
    left_out: int = Field(ge=0)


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


class SpokenQuestion(Record):
    challenge_id: str
    language: FeedbackLanguage
    question: str = Field(repr=False)
    audio: str = Field(repr=False)


class Evidence(Record):
    page: int
    start: int
    end: int
    excerpt: str


class AnswerIdea(Record):
    idea_id: str
    answer: str = Field(repr=False)
    evidence: Evidence | None


class Answer(Record):
    challenge_id: str
    ideas: tuple[AnswerIdea, AnswerIdea]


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


class ChapterInput(Record):
    client_request_id: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    title: str = Field(min_length=1, max_length=80, repr=False)
    text: str = Field(min_length=1, max_length=600_000, repr=False)

    @field_validator("title", "text")
    @classmethod
    def valid_text(cls, value, info):
        import unicodedata

        allowed = "\t\r\n" if info.field_name == "text" else ""
        if not value.strip() or any(
            unicodedata.category(c) in ("Cc", "Cs") and c not in allowed for c in value
        ) or (not allowed and ("\u2028" in value or "\u2029" in value)):
            raise ValueError("Invalid chapter text")
        return value


class ChapterConsent(Record):
    chapter_processing: StrictBool


class MissedIdea(Record):
    idea_id: str
    status: Literal["missing", "contradicted"]
    evidence: Evidence | None


class MissedItem(Record):
    page: int
    question: str
    question_language: str
    ideas: tuple[MissedIdea, ...]


class Missed(Record):
    book_id: str
    items: tuple[MissedItem, ...]
    summary: str | None
    summary_language: FeedbackLanguage | None


class LibraryEntry(Record):
    missed: int = Field(ge=0, default=0)
    book: Book
    kind: Literal["sample", "private"]
    bookmark: Bookmark | None
    open_challenges: tuple[OpenChallenge, ...]


class Library(Record):
    books: tuple[LibraryEntry, ...]
    chapter_processing: bool | None
    replaceable_ids: tuple[str, ...]
