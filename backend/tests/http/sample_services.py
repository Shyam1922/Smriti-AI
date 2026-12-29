"""A stand-in for the real services, for testing the routes only.

It remembers students in memory and replies with the approved v0.3 examples. It
reads no answer: the first check is always partial and the second is complete.
"""
import base64
import json
import time
from collections.abc import Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

from pydantic import BaseModel, ConfigDict

from backend.app.core.errors import ServiceError

# Not real sound. Every byte value is here, so a change on the way would show.
SOUND = b"RIFF\r\n\r\n--" + bytes(range(256))

SPOKEN = {"en": "Why do seed banks test seeds?", "hi": "बीज बैंक बीजों की जाँच क्यों करते हैं?"}

FIXTURES = Path(__file__).parents[3] / "contracts" / "fixtures" / "v0.3"


def example(name: str) -> dict:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


SCENARIOS = json.loads((FIXTURES.parent / "v0.4" / "scenarios.json").read_text(encoding="utf-8"))
CHAPTER_STEPS = {step["name"]: step for step in SCENARIOS["steps"]}
CHAPTER_CASES = {case["name"]: case for case in SCENARIOS["cases"]}


class Record(BaseModel):
    model_config = ConfigDict(extra="allow")


class SessionRecord(Record):
    expires_at: datetime


@dataclass
class Student:
    token: str
    expires_at: datetime
    consent: dict | None = None
    bookmark: dict | None = None
    question: dict | None = None
    questions: int = 0
    review: dict | None = None
    attempts: dict = field(default_factory=dict)
    used_activity_ids: set = field(default_factory=set)
    activity_id: str | None = None
    deadline: float = 0
    chapters: dict = field(default_factory=dict)  # the ID it was added with: the book
    replacements: set = field(default_factory=set)


class SampleServices:
    def __init__(self, now: Callable[[], datetime]):
        self.now = now
        self.students: dict[str, Student] = {}
        self.calls: list[tuple] = []
        self.open = 0
        self.seconds = 20  # for each request
        self.fail: dict[str, Exception] = {}  # method name: what it raises
        self.sessions = self.books = self.reading = self.challenges = self.assessment = self.reviews = self.speech = self.scans = self

    @asynccontextmanager
    async def connect(self):
        self.open += 1
        try:
            yield self
        finally:
            self.open -= 1

    def _called(self, name: str, *values) -> None:
        self.calls.append((name, *values))
        if name in self.fail:
            raise self.fail[name]

    def _renew(self, ctx: Student) -> None:
        if ctx.activity_id and ctx.activity_id not in ctx.used_activity_ids:
            ctx.used_activity_ids.add(ctx.activity_id)
            ctx.expires_at = self.now() + timedelta(days=14)

    def _summary(self, ctx: Student) -> dict:
        due = [ctx.review] if ctx.review and ctx.review["due_at"] <= self.now() else []
        return {"due_reviews": due, "next_review_at": ctx.review and ctx.review["due_at"]}

    async def start(self, cookie):
        self._called("start", cookie)
        created = cookie not in self.students
        if created:
            cookie = f"token-{len(self.students) + 1}"
            self.students[cookie] = Student(cookie, self.now() + timedelta(days=14))
        student = self.students[cookie]
        session = SessionRecord(expires_at=student.expires_at, consent=student.consent, feedback_languages=["en"])
        return SimpleNamespace(token=cookie, created=created, session=session)

    async def resolve(self, cookie, activity_id):
        self._called("resolve", cookie, activity_id)
        student = self.students.get(cookie)
        if not student or student.expires_at <= self.now():
            raise ServiceError("session_expired")
        student.activity_id = activity_id
        student.deadline = time.monotonic() + self.seconds
        return student

    async def delete_session(self, cookie):
        self._called("delete_session", cookie)
        self.students.pop(cookie, None)

    async def set_consent(self, ctx, text_assessment, speech):
        self._called("set_consent", text_assessment, speech)
        ctx.consent = {"text_assessment": text_assessment, "speech": speech}
        self._renew(ctx)
        return Record(**ctx.consent)

    async def set_chapter_consent(self, ctx, chapter_processing):
        self._called("set_chapter_consent", chapter_processing)
        self._renew(ctx)
        return Record(chapter_processing=chapter_processing)

    async def list_books(self, ctx):
        self._called("list_books")
        return Record(**CHAPTER_STEPS["library" if ctx.chapters else "sample-only"]["response"])

    async def add_book(self, ctx, client_request_id, title, text):
        self._called("add_book", client_request_id, title, text)
        created = client_request_id not in ctx.chapters
        if created:
            ctx.chapters[client_request_id] = Record(**{**CHAPTER_STEPS["created"]["response"], "title": title})
            self._renew(ctx)
        return SimpleNamespace(created=created, book=ctx.chapters[client_request_id])

    async def delete_book(self, ctx, book_id):
        self._called("delete_book", book_id)
        if book_id not in [book.book_id for book in ctx.chapters.values()]:
            raise ServiceError("not_found")
        ctx.chapters.clear()
        self._renew(ctx)

    async def open_missed(self, ctx, book_id, language):
        self._called("open_missed", book_id, language)
        if book_id != "seed":
            raise ServiceError("not_found")
        self._renew(ctx)
        return Record(book_id=book_id, items=[], summary=None, summary_language=None)

    async def replace_challenge(self, ctx, challenge_id):
        self._called("replace_challenge", challenge_id)
        created = ctx.activity_id not in ctx.replacements
        ctx.replacements.add(ctx.activity_id)
        self._renew(ctx)
        return SimpleNamespace(created=created, challenge=Record(**CHAPTER_STEPS["replaced"]["response"]))

    async def open_reader(self, ctx):
        self._called("open_reader")
        question = ctx.question if ctx.question and ctx.question["open"] else None
        location = {"book_id": "seed", "page": 2}
        return Record(
            book=example("opening-new")["response"]["book"],
            bookmark=ctx.bookmark,
            **self._summary(ctx),
            open_challenge=question and {**self._challenge(question), **location},
        )

    async def read_page(self, ctx, book_id, page):
        if isinstance(page, bytes):  # the scan service has a method of the same name
            return await self._read_scan(ctx, book_id, page)
        self._called("read_page", book_id, page)
        if book_id != "seed" or page not in (1, 2):
            raise ServiceError("not_found")
        self._renew(ctx)
        return Record(**example("sample-page-one" if page == 1 else "sample-page")["response"])

    async def _read_scan(self, ctx, language, image):
        self._called("read_scan", language, image)
        self._renew(ctx)
        return Record(text="Roots absorb water.", left_out=1)

    async def save_bookmark(self, ctx, book_id, page):
        self._called("save_bookmark", book_id, page)
        if book_id != "seed" or page not in (1, 2):
            raise ServiceError("not_found")
        ctx.bookmark = {"book_id": book_id, "page": page}
        self._renew(ctx)
        return Record(**ctx.bookmark)

    @staticmethod
    def _challenge(question: dict) -> dict:
        shown = {"challenge_id": question["id"], "source_viewed": question["source_viewed"]}
        return {**example("challenge")["response"], **shown}

    async def create_challenge(self, ctx, book_id, page, review_of):
        self._called("create_challenge", book_id, page, review_of)
        if book_id != "seed" or page != 2:
            raise ServiceError("not_found")
        if review_of is not None:
            if not ctx.review or not ctx.attempts:
                raise ServiceError("not_found")
            if ctx.review["challenge_id"] != review_of or ctx.review["due_at"] > self.now():
                raise ServiceError("review_not_due")
        created = not ctx.question or not ctx.question["open"] or ctx.question["id"] == review_of
        if created:
            ctx.questions += 1
            ctx.question = {"id": f"q{ctx.questions}", "source_viewed": False, "open": True, "checks": 0}
        self._renew(ctx)
        return SimpleNamespace(created=created, challenge=Record(**self._challenge(ctx.question)))

    async def mark_source_viewed(self, ctx, challenge_id):
        self._called("mark_source_viewed", challenge_id)
        if not ctx.question or ctx.question["id"] != challenge_id:
            raise ServiceError("not_found")
        if not ctx.question["open"]:
            raise ServiceError("challenge_closed")
        if not ctx.question["source_viewed"]:
            ctx.question["source_viewed"] = True
            self._renew(ctx)
        return Record(source_viewed=True)

    async def reveal_answer(self, ctx, challenge_id):
        self._called("reveal_answer", challenge_id)
        if not ctx.question or ctx.question["id"] != challenge_id:
            raise ServiceError("not_found")
        ctx.question["source_viewed"] = True
        self._renew(ctx)
        ideas = example("partial-answer")["response"]["ideas"]
        return Record(
            challenge_id=challenge_id,
            ideas=[dict(idea_id=i["idea_id"], answer="Seeds age slowly.", evidence=i["evidence"]) for i in ideas],
        )

    async def submit_attempt(
        self, ctx, challenge_id, client_request_id, answer, source_viewed, feedback_language
    ):
        sent = (challenge_id, answer, source_viewed, feedback_language)
        self._called("submit_attempt", client_request_id, *sent)
        question = ctx.question
        if not question or question["id"] != challenge_id:
            raise ServiceError("not_found")
        if client_request_id in ctx.attempts:
            earlier, feedback = ctx.attempts[client_request_id]
            if earlier != sent:
                raise ServiceError("request_conflict")
            return feedback
        if not (ctx.consent and ctx.consent["text_assessment"]):
            raise ServiceError("consent_required")
        if feedback_language != "en":
            raise ServiceError("invalid_input")
        if not question["open"]:
            raise ServiceError("challenge_closed")
        assisted = question["source_viewed"] or source_viewed
        name = "partial-answer" if not question["checks"] else "assisted-retry" if assisted else "successful-retry"
        question["checks"] += 1
        question["open"] = name == "partial-answer"
        due_at = self.now() + (timedelta(days=1) if name == "successful-retry" else timedelta(minutes=10))
        ctx.review = {"challenge_id": challenge_id, "book_id": "seed", "page": 2, "due_at": due_at}
        times = {"assessed_at": self.now(), "next_review_at": due_at}
        feedback = Record(**{**example(name)["response"], "challenge_id": challenge_id, **times})
        ctx.attempts[client_request_id] = (sent, feedback)
        self._renew(ctx)
        return feedback

    async def transcribe(self, ctx, audio):
        self._called("transcribe", audio)
        if not (ctx.consent and ctx.consent["speech"]):
            raise ServiceError("consent_required")
        self._renew(ctx)
        return Record(**example("transcript")["response"])

    async def synthesize(self, ctx, attempt_id):
        self._called("synthesize", attempt_id)
        if attempt_id not in [feedback.attempt_id for _, feedback in ctx.attempts.values()]:
            raise ServiceError("not_found")
        if not ctx.consent["speech"]:
            raise ServiceError("consent_required")
        self._renew(ctx)
        return SimpleNamespace(data=SOUND, media_type="audio/wav")

    async def read_question(self, ctx, challenge_id, language):
        self._called("read_question", challenge_id, language)
        if not ctx.question or ctx.question["id"] != challenge_id:
            raise ServiceError("not_found")
        if not ctx.consent["speech"]:
            raise ServiceError("consent_required")
        if language not in SPOKEN:
            raise ServiceError("invalid_input")
        self._renew(ctx)
        sound = base64.b64encode(SOUND).decode()
        return Record(challenge_id=challenge_id, language=language, question=SPOKEN[language], audio=sound)

    async def due_reviews(self, ctx):
        self._called("due_reviews")
        return Record(**self._summary(ctx))
