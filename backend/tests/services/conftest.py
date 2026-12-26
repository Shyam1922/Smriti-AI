import asyncio
from datetime import UTC, datetime, timedelta

import pytest

from backend.app.core.errors import ServiceError
from backend.app.database.sample_book import add_sample_book
from backend.app.database.sqlite import migrate, transaction
from backend.app.intelligence.assessment import assess
from backend.app.schemas.assessment import ModelReply
from backend.app.services.bundle import Services

COMPLETE = ("covered", "covered")
PARTIAL = ("covered", "missing")
UNCERTAIN = ("covered", "uncertain")


class World:
    """The real services on a temporary database, with a clock and a made-up checker."""

    def __init__(self, path):
        self.path = path
        self.now = datetime(2026, 12, 25, 4, 30, tzinfo=UTC)
        self.verdict = COMPLETE  # or an exception to raise
        self.checked = []  # every answer that reached the checker
        self.gate = None  # an event that a check waits for
        self.count = 0
        migrate(path)
        add_sample_book(path)
        self.services = Services(path, self.check, lambda: self.now)

    async def check(self, answer, seconds):
        assert 0 < seconds <= 20
        self.checked.append(answer.answer)
        verdict = self.verdict
        if self.gate:
            async with asyncio.timeout(5):
                await self.gate.wait()
        if isinstance(verdict, Exception):
            raise verdict
        ideas = [{"idea_id": key, "status": status} for key, status in zip(("storage", "germination"), verdict)]
        return assess(ModelReply(ideas=ideas))

    def wait(self, **time):
        self.now += timedelta(**time)

    def new_id(self):
        self.count += 1
        return f"act-{self.count}"

    async def visitor(self, allow=True):
        student = Student(self, (await self.services.sessions.start(None)).token)
        if allow:
            await student.allow(True)
        return student

    def rows(self, table, columns="*"):
        with transaction(self.path) as db:
            return [tuple(row) for row in db.execute(f"SELECT {columns} FROM {table}")]

    async def being_checked(self, number=1):
        async with asyncio.timeout(5):
            while len(self.checked) < number:
                await asyncio.sleep(0.005)


class Student:
    """One browser. Each call is a new deliberate action unless it is given an ID."""

    def __init__(self, world, token):
        self.world, self.token = world, token

    async def _context(self, activity_id):
        return await self.world.services.sessions.resolve(self.token, activity_id)

    async def expires_at(self):
        return (await self._context(None)).expires_at

    async def allow(self, text, speech=False):
        ctx = await self._context(self.world.new_id())
        return await self.world.services.sessions.set_consent(ctx, text, speech)

    async def open(self):
        return await self.world.services.reading.open_reader(await self._context("open"))

    async def read(self, page, activity_id=None, book="seed"):
        return await self.world.services.reading.read_page(await self._context(activity_id), book, page)

    async def save_place(self, page, book="seed"):
        ctx = await self._context(self.world.new_id())
        return await self.world.services.reading.save_bookmark(ctx, book, page)

    async def ask(self, review_of=None, page=2, activity_id=None):
        ctx = await self._context(activity_id or self.world.new_id())
        grant = await self.world.services.challenges.create_challenge(ctx, "seed", page, review_of)
        return grant.challenge, grant.created

    async def look(self, question, activity_id=None):
        ctx = await self._context(activity_id or self.world.new_id())
        return await self.world.services.challenges.mark_source_viewed(ctx, question.challenge_id)

    async def answer(self, question, verdict=None, text="Cold slows ageing.", *, looked=False, id=None, language="en"):
        if verdict:
            self.world.verdict = verdict
        id = id or self.world.new_id()
        return await self.world.services.assessment.submit_attempt(
            await self._context(id), question.challenge_id, id, text, looked, language
        )

    async def due(self):
        return await self.world.services.reviews.due_reviews(await self._context("poll"))


class refuses:
    """Checks for the service error with this code."""

    def __init__(self, code):
        self.code = code

    def __enter__(self):
        return self

    def __exit__(self, kind, error, _):
        assert kind is ServiceError, f"expected {self.code}, got {error!r}"
        assert error.code == self.code
        self.error = error
        return True


@pytest.fixture
def world(tmp_path):
    return World(tmp_path / "smriti.sqlite3")
