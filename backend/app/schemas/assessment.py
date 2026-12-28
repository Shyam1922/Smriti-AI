"""Internal assessment types for sample and private questions. These are not HTTP response records."""
from typing import Literal, get_args

from pydantic import BaseModel, ConfigDict, Field, field_validator

FeedbackLanguage = Literal["en", "hi", "bn", "gu", "kn", "ml", "mr", "or", "pa", "ta", "te"]
FEEDBACK_LANGUAGES = get_args(FeedbackLanguage)
IdeaID = Literal["storage", "germination"]
IDEA_ORDER = get_args(IdeaID)  # page order
Status = Literal["covered", "missing", "contradicted", "uncertain"]


class StrictRecord(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, frozen=True, hide_input_in_errors=True)


class SeedAnswer(StrictRecord):
    answer: str = Field(min_length=1, max_length=10_000, repr=False)
    feedback_language: FeedbackLanguage = "en"

    @field_validator("answer")
    @classmethod
    def nonblank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Answer is blank")
        return value


class Judgment(StrictRecord):
    idea_id: IdeaID
    status: Status


class ModelReply(StrictRecord):
    ideas: list[Judgment] = Field(min_length=2, max_length=2)

    @field_validator("ideas")
    @classmethod
    def each_once(cls, ideas: list[Judgment]) -> list[Judgment]:
        if {idea.idea_id for idea in ideas} != set(IDEA_ORDER):
            raise ValueError("Expected each required idea exactly once")
        return ideas


class ChapterIdea(StrictRecord):
    idea_id: str
    criterion: str
    source: str
    hint: str
    hint_hi: str | None = None
    label: str


class ChapterAnswer(SeedAnswer):
    question: str = Field(repr=False)
    ideas: tuple[ChapterIdea, ChapterIdea] = Field(repr=False)


class ChapterJudgment(StrictRecord):
    idea_id: str
    status: Status


class ChapterReply(StrictRecord):
    ideas: list[ChapterJudgment] = Field(min_length=2, max_length=2)


class IdeaMessage(ChapterJudgment):
    message: str


class Assessment(StrictRecord):
    language: FeedbackLanguage
    result: Literal["complete", "partial", "uncertain"]
    ideas: tuple[IdeaMessage, IdeaMessage]
    hint: str | None
    retry_allowed: bool
