"""Checks each request before a service sees it: origin, cookie, activity ID and JSON body."""
import re
from collections.abc import AsyncIterator
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from ..core.errors import ServiceError
from .services import AudioOutput, Context, Services

COOKIE = "smriti_session"
# Far more than 2,000 characters need, even when each one is written as an escape.
MAX_BODY_BYTES = 64 * 1024
_ACTIVITY_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
_INTEGER = re.compile(r"-?[0-9]+")


class Input(BaseModel):
    """Exactly the documented keys, with no type conversion."""

    model_config = ConfigDict(extra="forbid", strict=True, hide_input_in_errors=True)


class NoInput(Input):
    pass


class ConsentInput(Input):
    text_assessment: bool
    speech: bool


class BookmarkInput(Input):
    page: int


class ChallengeInput(Input):
    book_id: str
    page: int
    review_of: str | None


class SourceViewInput(Input):
    source_viewed: bool

    @field_validator("source_viewed")
    @classmethod
    def only_true(cls, source_viewed: bool) -> bool:
        if not source_viewed:
            raise ValueError("a source view cannot be undone")
        return source_viewed


class AttemptInput(Input):
    challenge_id: str
    client_request_id: str
    answer: str = Field(max_length=2000)
    source_viewed: bool
    feedback_language: str

    @field_validator("answer")
    @classmethod
    def has_words(cls, answer: str) -> str:
        if not answer.strip():
            raise ValueError("blank answer")
        return answer


class SynthesisInput(Input):
    attempt_id: str


def page_number(text: str) -> int:
    """A page in a path. Not a whole number is a mistake, and an impossible one doesn't exist."""
    if not _INTEGER.fullmatch(text):
        raise ServiceError("invalid_input")
    digits = text.lstrip("-0")  # 02 is page 2
    if len(digits) > 9:
        raise ServiceError("not_found")
    number = int(digits or "0")
    return -number if text.startswith("-") else number


async def read_json[Body: Input](request: Request, model: type[Body]) -> Body:
    media_type = request.headers.get("Content-Type", "").partition(";")[0]
    if media_type.strip().lower() != "application/json":
        raise ServiceError("unsupported_media")
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > MAX_BODY_BYTES:
            raise ServiceError("invalid_input")
    try:
        return model.model_validate_json(bytes(body))
    except ValidationError as error:
        broken = any(problem["type"] == "json_invalid" for problem in error.errors())
        raise ServiceError("bad_json" if broken else "invalid_input") from None


def check_origin(request: Request) -> None:
    """Only our own pages may change anything. Browsers don't let a page fake its origin."""
    if request.method != "GET" and request.headers.get("Origin") not in request.app.state.allowed_origins:
        raise ServiceError("forbidden_origin")


def check_activity_id(request: Request) -> None:
    """The ID is optional, but a badly written one is refused on every route."""
    activity_id = request.headers.get("X-Activity-ID")
    if activity_id is not None and not _ACTIVITY_ID.fullmatch(activity_id):
        raise ServiceError("invalid_input")


def send(record: BaseModel, status: int = 200) -> Response:
    return Response(record.model_dump_json(), status, media_type="application/json")


def set_cookie(response: Response, token: str, expires_at: datetime) -> None:
    response.set_cookie(
        COOKIE, token, expires=expires_at.astimezone(UTC), path="/", secure=True, httponly=True, samesite="lax"
    )


@dataclass
class Call:
    """A request from a student with an active session."""

    request: Request
    services: Services
    ctx: Context
    activity_id: str | None

    def __post_init__(self) -> None:
        self._expires_at = self.ctx.expires_at

    def reply(self, record: BaseModel, status: int = 200) -> Response:
        return self._renew_cookie(send(record, status))

    def reply_with_sound(self, sound: AudioOutput) -> Response:
        return self._renew_cookie(Response(sound.data, media_type=sound.media_type))

    def _renew_cookie(self, response: Response) -> Response:
        # If this action renewed the session, the cookie must last just as long.
        if self.ctx.expires_at != self._expires_at:
            set_cookie(response, self.request.cookies[COOKIE], self.ctx.expires_at)
        return response


async def _open_call(request: Request) -> AsyncIterator[Call]:
    activity_id = request.headers.get("X-Activity-ID")
    async with request.app.state.open_services() as services:
        ctx = await services.sessions.resolve(request.cookies.get(COOKIE), activity_id)
        yield Call(request, services, ctx, activity_id)


# "function" closes the services before the reply is sent, not after.
StudentCall = Annotated[Call, Depends(_open_call, scope="function")]
