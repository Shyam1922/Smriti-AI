"""Only a trusted offline demo may skip provider reservations."""
import httpx
import pytest

from backend.app.api.services import AudioInput
from backend.app.services import bundle
from backend.app.services.assessment import ask_sarvam, checking_is_off
from backend.app.services.bundle import Services
from backend.app.services.recordings import wav
from backend.tests.http.sample_server import look_for_words
from backend.tests.services.conftest import refuses

pytestmark = pytest.mark.asyncio


async def test_demo_ignores_live_settings_and_never_spends(world, monkeypatch):
    monkeypatch.setenv("SMRITI_LIVE_CHECKS", "1")
    monkeypatch.setenv("SMRITI_LIVE_SPEECH", "1")
    monkeypatch.setenv("SMRITI_SESSION_DAILY_REQUESTS", "20")
    monkeypatch.setenv("SMRITI_APP_DAILY_REQUESTS", "200")
    monkeypatch.setattr(bundle, "SarvamSpeech", lambda: pytest.fail("speech client created"))
    monkeypatch.setattr(httpx, "AsyncHTTPTransport", lambda **kw: pytest.fail("provider dispatch"))
    world.services = Services(world.path, look_for_words, lambda: world.now, offline_demo=True)
    student = await world.visitor(allow=False)
    question, _ = await student.ask()
    with refuses("consent_required"):
        await student.answer(question)
    await student.allow(True, True)
    for i in range(21):
        grade = await student.answer(question, id=f"demo-{i}")
        assert grade.result == "partial"
    assert await student.answer(question, id="demo-20") == grade
    with refuses("request_conflict"):
        await student.answer(question, text="Something else", id="demo-20")
    final = await student.answer(question, text="Cold slows ageing. Staff check if seeds sprout.")
    assert final.result == "complete"
    assert len(world.rows("attempts")) == 22
    audio = AudioInput(wav(bytes([0, 1, 0, 2]) * 8000), "audio/wav")
    with refuses("unavailable"):
        await world.services.speech.transcribe(await student._context("record"), audio)
    with refuses("unavailable"):
        await world.services.speech.synthesize(await student._context("play"), grade.attempt_id)
    for table in ("voice_requests", "session_usage", "app_usage"):
        assert not world.rows(table)


async def test_exemption_is_per_bundle_and_preserves_existing_usage(world, monkeypatch):
    monkeypatch.setenv("SMRITI_SESSION_DAILY_REQUESTS", "1")
    monkeypatch.setenv("SMRITI_APP_DAILY_REQUESTS", "1")
    normal = Services(world.path, look_for_words, lambda: world.now)
    world.services = normal
    student = await world.visitor()
    question, _ = await student.ask()
    await student.answer(question)
    before = world.rows("session_usage"), world.rows("app_usage")
    assert all(before)
    world.services = Services(world.path, look_for_words, lambda: world.now, offline_demo=True)
    await student.answer(question)
    world.services = normal
    with refuses("rate_limited"):
        await student.answer(question)
    assert before == (world.rows("session_usage"), world.rows("app_usage"))


@pytest.mark.parametrize("checker", [ask_sarvam, checking_is_off])
async def test_builtin_checkers_cannot_opt_out_of_limits(world, checker):
    with pytest.raises(ValueError, match="local checker"):
        Services(world.path, checker, offline_demo=True)


async def test_truthy_string_cannot_disable_limits(world):
    with pytest.raises(TypeError, match="boolean"):
        Services(world.path, look_for_words, offline_demo="false")
