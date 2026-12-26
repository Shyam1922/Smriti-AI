"""Spend controls are shared across workers using the same SQLite file."""
import asyncio

import pytest

from backend.app.api.services import AudioInput
from backend.app.core.errors import ServiceError
from backend.app.database.sqlite import transaction
from backend.app.services.bundle import Services
from backend.app.services.recordings import wav
from backend.app.services.speech import SpeechService
from backend.app.services.store import Store
from backend.tests.services.conftest import PARTIAL, refuses

pytestmark = pytest.mark.asyncio
GUEST = "SMRITI_SESSION_DAILY_REQUESTS"
APP = "SMRITI_APP_DAILY_REQUESTS"


@pytest.fixture(autouse=True)
def limits(monkeypatch):
    monkeypatch.setenv(GUEST, "1")
    monkeypatch.setenv(APP, "2")


async def test_saved_replay_free_and_ist_rollover(world):
    student = await world.visitor()
    q, _ = await student.ask()
    world.now = world.now.replace(hour=18, minute=29, second=59)
    original = await student.answer(q, PARTIAL, id="first")
    world.services = Services(world.path, world.check, lambda: world.now)
    assert await student.answer(q, id="first") == original
    with refuses("rate_limited") as error:
        await student.answer(q, id="second")
    assert error.error.retry_after == 1 and len(world.checked) == 1
    assert world.rows("session_usage", "requests") == [(1,)]
    world.wait(seconds=1)
    await student.answer(q, id="second")
    assert len(world.checked) == 2 and world.rows("app_usage", "requests") == [(1,)]


async def test_session_deletion_does_not_reset_total(world):
    for _ in range(2):
        student = await world.visitor()
        await student.answer((await student.ask())[0])
        await world.services.sessions.delete_session(student.token)
    assert not world.rows("session_usage")
    student = await world.visitor()
    with refuses("rate_limited"):
        await student.answer((await student.ask())[0])
    assert len(world.checked) == 2 and world.rows("app_usage", "requests") == [(2,)]


async def test_concurrent_last_slot(world, monkeypatch):
    monkeypatch.setenv(APP, "1")
    a, b = await world.visitor(), await world.visitor()
    qa, qb = (await a.ask())[0], (await b.ask())[0]
    results = await asyncio.gather(a.answer(qa), b.answer(qb), return_exceptions=True)
    assert [r.code for r in results if isinstance(r, ServiceError)] == ["rate_limited"]
    assert len(world.checked) == len(world.rows("attempts")) == 1


async def test_timeout_can_cost_credits_and_does_not_renew(world):
    student = await world.visitor()
    question = (await student.ask())[0]
    before = await student.expires_at()
    world.wait(minutes=2)
    with refuses("assessment_timeout"):
        await student.answer(question, ServiceError("assessment_timeout"), id="try")
    with refuses("rate_limited"):
        await student.answer(question, PARTIAL, id="try")
    assert len(world.checked) == 1 and await student.expires_at() == before


@pytest.mark.parametrize("setting,value,code", [
    (APP, "0", "rate_limited"), (GUEST, "0", "rate_limited"),
    (GUEST, "-1", "unavailable"), (APP, "oops", "unavailable"),
])
async def test_invalid_limits_fail_closed(world, monkeypatch, setting, value, code):
    monkeypatch.setenv(setting, value)
    student = await world.visitor()
    with refuses(code):
        await student.answer((await student.ask())[0])
    assert not world.checked and not world.rows("app_usage")


async def test_voice_and_grading_share_limit(world):
    student = await world.visitor()
    await student.allow(True, True)
    voice = SpeechService(Store(world.path, lambda: world.now), object())
    frames = bytes([0, 1, 0, 2]) * 8000
    with refuses("rate_limited"):
        await voice.transcribe(await student._context("long"), AudioInput(wav(frames * 31), "audio/wav"))
    assert not world.rows("app_usage")
    feedback = await student.answer((await student.ask())[0])
    with refuses("rate_limited"):
        await voice.transcribe(await student._context("short"), AudioInput(wav(frames), "audio/wav"))
    with refuses("rate_limited"):
        await voice.synthesize(await student._context("play"), feedback.attempt_id)
    assert world.rows("app_usage", "requests") == [(1,)]


@pytest.mark.parametrize("corrupt", [
    "DELETE FROM required_ideas WHERE idea_id='storage'",
    "UPDATE required_ideas SET criterion='wrong'",
    "UPDATE questions SET question='wrong'",
])
async def test_checker_must_match_prepared_question(world, corrupt):
    a, b = await world.visitor(), await world.visitor()
    question = (await a.ask())[0]
    with transaction(world.path, write=True) as db:
        db.execute(corrupt)
    with refuses("unavailable"):
        await b.ask()
    with refuses("unavailable"):
        await a.answer(question)
    assert len(world.rows("challenges")) == 1
    assert not world.checked and not world.rows("session_usage")
