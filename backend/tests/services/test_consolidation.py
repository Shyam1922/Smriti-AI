"""Offline regressions for CX-088. No real voice, key or provider connection."""
import asyncio

import httpx
import pytest

from backend.app.api.services import AudioInput
from backend.app.core.errors import ServiceError
from backend.app.database.sqlite import transaction
from backend.app.schemas.records import Transcript
from backend.app.services.assessment import ask_sarvam
from backend.app.services.bundle import Services
from backend.app.services.recordings import wav
from backend.app.services.speech import SpeechService
from backend.app.services.store import Store
from backend.tests.services.conftest import PARTIAL, refuses

pytestmark = pytest.mark.asyncio
SOUND = wav(bytes([0, 1, 0, 2]) * 8000)
AUDIO = AudioInput(SOUND, "audio/wav")


async def test_wrong_sentence_with_valid_offsets_is_never_revealed(world):
    student = await world.visitor()
    other = await world.visitor()
    question, _ = await student.ask()
    with transaction(world.path, write=True) as db:
        text = db.execute("SELECT text FROM pages WHERE page=2").fetchone()[0]
        start = text.index("If too few")
        db.execute(
            "UPDATE required_ideas SET start_offset=?, end_offset=?, excerpt=? WHERE idea_id='germination'",
            (start, len(text), text[start:]),
        )
    with refuses("unavailable"):
        await other.ask()
    assert len(world.rows("challenges")) == 1
    grade = await student.answer(question, ("missing", "covered"))
    assert grade.result == "partial" and grade.next_review_at is not None
    assert grade.ideas[0].evidence is not None
    assert grade.ideas[1].status == "covered" and grade.ideas[1].evidence is None
    assert text[start:] not in grade.model_dump_json()


@pytest.mark.parametrize("key", [None, " ", "invalid key"])
async def test_bad_configuration_spends_no_quota_on_any_path(world, monkeypatch, key):
    student = await world.visitor()
    await student.allow(True, True)
    question, _ = await student.ask()
    grade = await student.answer(question, PARTIAL)
    before = world.rows("session_usage"), world.rows("app_usage")
    if key is None:
        monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    else:
        monkeypatch.setenv("SARVAM_API_KEY", key)
    monkeypatch.setattr(httpx, "AsyncHTTPTransport", lambda **kw: pytest.fail("unexpected dispatch"))
    monkeypatch.setenv("SMRITI_LIVE_SPEECH", "1")
    world.services = Services(world.path, ask_sarvam, lambda: world.now)
    with refuses("unavailable"):
        await student.answer(question, id="grade")
    with refuses("unavailable"):
        await world.services.speech.transcribe(await student._context("record"), AUDIO)
    with refuses("unavailable"):
        await world.services.speech.synthesize(await student._context("play"), grade.attempt_id)
    assert before == (world.rows("session_usage"), world.rows("app_usage"))
    assert not world.rows("voice_requests")


class Voice:
    def __init__(self):
        self.calls = 0
        self.started = asyncio.Event()
        self.release = asyncio.Event()
        self.release.set()
        self.fail = False

    async def wait(self):
        self.calls += 1
        self.started.set()
        await asyncio.wait_for(self.release.wait(), 3)
        if self.fail:
            raise ServiceError("speech_timeout")

    async def transcribe(self, audio, seconds):
        await self.wait()
        return Transcript(text="private spoken draft", language="en-IN")

    async def synthesize(self, text, language, seconds):
        await self.wait()
        return SOUND


@pytest.mark.parametrize("play", [False, True])
async def test_concurrent_voice_and_completed_replay(world, play):
    student = await world.visitor()
    await student.allow(True, True)
    grade = await student.answer((await student.ask())[0], PARTIAL)
    voice = Voice()
    service = SpeechService(Store(world.path, lambda: world.now), voice)
    second_worker = SpeechService(Store(world.path, lambda: world.now), voice)

    async def request(worker):
        ctx = await student._context("same")
        if play:
            return await worker.synthesize(ctx, grade.attempt_id)
        return await worker.transcribe(ctx, AUDIO)

    voice.release.clear()
    task = asyncio.create_task(request(service))
    try:
        await asyncio.wait_for(voice.started.wait(), 3)
        with refuses("in_progress") as error:
            await request(second_worker)
        assert error.error.retry_after > 0
    finally:
        voice.release.set()
    reply = await task
    expiry = await student.expires_at()
    world.wait(seconds=2)
    assert await request(service) == reply
    assert await student.expires_at() == expiry
    with refuses("request_conflict"):
        await request(second_worker)  # durable receipt, no cached result after restart
    world.wait(seconds=58)
    with refuses("request_conflict"):
        await request(service)
    assert voice.calls == 1
    assert world.rows("session_usage", "requests") == [(2,)]  # grade and one voice request
    assert world.rows("activity_ids", "activity_id").count(("same",)) == 1
    assert SOUND not in world.path.read_bytes()
    assert b"private spoken draft" not in world.path.read_bytes()
    await student.allow(True, False)
    with refuses("consent_required"):
        await request(service)
    await world.services.sessions.delete_session(student.token)
    assert not world.rows("voice_requests")


async def test_changed_recording_and_distinct_guests(world):
    voice = Voice()
    service = SpeechService(Store(world.path, lambda: world.now), voice)
    for _ in range(2):
        student = await world.visitor()
        await student.allow(False, True)
        await service.transcribe(await student._context("repeat"), AUDIO)
        changed = AudioInput(wav(bytes([0, 4, 0, 2]) * 8000), "audio/wav")
        with refuses("request_conflict"):
            await service.transcribe(await student._context("repeat"), changed)
    assert voice.calls == 2


async def test_retry_after_failure_is_explicit_and_both_reservations_count(world):
    student = await world.visitor()
    await student.allow(False, True)
    voice = Voice()
    service = SpeechService(Store(world.path, lambda: world.now), voice)
    voice.fail = True
    with refuses("speech_timeout"):
        await service.transcribe(await student._context("retry"), AUDIO)
    assert voice.calls == 1 and not world.rows("voice_requests")
    voice.fail = False
    await service.transcribe(await student._context("retry"), AUDIO)
    assert voice.calls == 2 and world.rows("app_usage", "requests") == [(2,)]


async def test_no_activity_header_short_window_only(world):
    student = await world.visitor()
    await student.allow(False, True)
    voice = Voice()
    service = SpeechService(Store(world.path, lambda: world.now), voice)
    expiry = await student.expires_at()
    for delay in (0, 59, 1):
        world.wait(seconds=delay)
        await service.transcribe(await student._context(None), AUDIO)
    assert voice.calls == 2 and await student.expires_at() == expiry


@pytest.mark.parametrize("how", ["withdraw", "delete", "expire"])
async def test_session_lifecycle_clears_memory_and_receipts(world, how):
    student = await world.visitor()
    await student.allow(False, True)
    store = world.services.speech._store
    service = SpeechService(store, Voice())
    ctx = await student._context("voice")
    await service.transcribe(ctx, AUDIO)
    token, = world.rows("voice_requests", "token")[0]
    assert store.voice_reply(ctx.session_id, token) is not None
    if how == "withdraw":
        await student.allow(False, False)
    elif how == "delete":
        await world.services.sessions.delete_session(student.token)
    else:
        world.wait(days=14)
        await world.services.sessions.delete_expired()
    assert store.voice_reply(ctx.session_id, token) is None
    if how != "withdraw":
        assert not world.rows("voice_requests")
