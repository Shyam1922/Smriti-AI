"""Real routes and SQLite, with in-memory audio and a fake HTTP transport."""
import base64
import json
import shutil
import subprocess
from datetime import timedelta

import httpx
import pytest

from backend.app.api.services import AudioInput
from backend.app.core.errors import ServiceError
from backend.app.integrations.sarvam.speech import SarvamSpeech
from backend.app.main import create_app
from backend.app.schemas.assessment import FEEDBACK_LANGUAGES
from backend.app.schemas.records import Transcript
from backend.app.services.bundle import Services
from backend.app.services.recordings import SECOND, recording, wav
from backend.app.services.speech import SpeechService
from backend.app.services.store import Store
from backend.tests.services.conftest import PARTIAL, refuses

FRAMES = b"\x00\x04\x00\xfc" * 8000
SOUND = wav(FRAMES)
INPUT = AudioInput(SOUND, "audio/wav")


@pytest.fixture
def requests(monkeypatch):
    sent = []

    def reply(req):
        sent.append(req)
        assert req.headers["api-subscription-key"] == "fake"
        assert req.url.host == "api.sarvam.ai"
        if req.url.path == "/speech-to-text":
            return httpx.Response(200, json={"transcript": " बीज ", "language_code": "hi-IN"})
        assert req.url.path == "/text-to-speech"
        return httpx.Response(200, json={"audios": [base64.b64encode(SOUND).decode()]})

    def transport(**options):
        assert options["retries"] == 0
        return httpx.MockTransport(reply)

    monkeypatch.setenv("SARVAM_API_KEY", "fake")
    monkeypatch.setattr(httpx, "AsyncHTTPTransport", transport)
    return sent


@pytest.mark.asyncio
@pytest.mark.parametrize("language", FEEDBACK_LANGUAGES)
async def test_voice_round_trip(world, requests, monkeypatch, language):
    monkeypatch.setenv("SMRITI_LIVE_SPEECH", "1")
    world.services = Services(world.path, world.check, lambda: world.now)
    origin = "https://smriti.test"
    app = create_app(world.services.open, [origin])
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url=origin + "/api/v1/", headers={"Origin": origin}
    ) as client:
        session = await client.post("sessions", json={})
        assert session.json()["feedback_languages"] == list(FEEDBACK_LANGUAGES)
        files = {"audio": ("private-name.wav", SOUND, "audio/wav")}
        denied = await client.post("speech/transcribe", files=files)
        assert denied.status_code == 403 and not requests
        await client.put("sessions/current/consent", json={"text_assessment": False, "speech": True})
        world.wait(minutes=1)
        reply = await client.post("speech/transcribe", files=files, headers={"X-Activity-ID": "record"})
        assert reply.json() == {"text": "बीज", "language": "hi-IN"}
        assert "set-cookie" in reply.headers and not world.checked and not world.rows("attempts")
        again = await client.post("speech/transcribe", files=files, headers={"X-Activity-ID": "record"})
        assert again.json() == reply.json() and "set-cookie" not in again.headers and len(requests) == 1
        assert SOUND in requests[0].content and b"private-name" not in requests[0].content
        assert b"saaras:v4" in requests[0].content and b'name="file"' in requests[0].content
        await client.put("sessions/current/consent", json={"text_assessment": True, "speech": True})
        challenge = await client.post("challenges", json={"book_id": "seed", "page": 2, "review_of": None})
        world.verdict = PARTIAL
        invalid = await client.post("attempts", headers={"X-Activity-ID": "invalid"}, json={
            "challenge_id": challenge.json()["challenge_id"], "client_request_id": "invalid",
            "answer": "private", "feedback_language": "fr", "source_viewed": False,
        })
        assert invalid.status_code == 422 and invalid.json()["error"]["code"] == "invalid_input"
        assert len(requests) == 1 and not world.checked
        grade = (await client.post("attempts", headers={"X-Activity-ID": "check"}, json={
            "challenge_id": challenge.json()["challenge_id"], "client_request_id": "check",
            "answer": "बीज ठंडे रहते हैं।", "feedback_language": language, "source_viewed": False,
        })).json()
        world.wait(minutes=1)
        assert grade["language"] == language
        if language == "hi":
            assert grade["hint"].startswith("कर्मचारियों")
        result = await client.post("speech/synthesize", json={"attempt_id": grade["attempt_id"]},
                                   headers={"X-Activity-ID": "play"})
        assert result.content == SOUND and result.headers["content-type"] == "audio/wav"
        assert "set-cookie" in result.headers and len(requests) == 2
        again = await client.post("speech/synthesize", json={"attempt_id": grade["attempt_id"]},
                                  headers={"X-Activity-ID": "play"})
        assert again.content == SOUND and "set-cookie" not in again.headers and len(requests) == 2
        assert world.rows("app_usage", "requests") == [(3,)]
        payload = json.loads(requests[-1].content)
        assert payload == {
            "text": " ".join([i["message"] for i in grade["ideas"]] + [grade["hint"]]),
            "model": "bulbul:v3", "language_code": ("od-IN" if language == "or" else f"{language}-IN"), "output_audio_codec": "wav", "speech_sample_rate": 16000,
        }


@pytest.mark.asyncio
async def test_voice_disabled_by_default(world, requests, monkeypatch):
    monkeypatch.delenv("SMRITI_LIVE_SPEECH", raising=False)
    world.services = Services(world.path, world.check, lambda: world.now)
    student = await world.visitor()
    await student.allow(True, True)
    with refuses("unavailable"):
        await world.services.speech.transcribe(await student._context("talk"), INPUT)
    assert not requests


@pytest.mark.asyncio
async def test_foreign_attempt_and_stale_permission(world, requests):
    a, b = await world.visitor(), await world.visitor()
    await b.allow(True, True)
    speech = SpeechService(Store(world.path, lambda: world.now), SarvamSpeech())
    attempt = await a.answer((await a.ask())[0])
    ctx = await b._context("voice")
    with refuses("not_found"):
        await speech.synthesize(ctx, attempt.attempt_id)
    await b.allow(True, False)
    with refuses("consent_required"):
        await speech.transcribe(ctx, INPUT)
    with refuses("consent_required"):
        await speech.synthesize(await a._context("v"), attempt.attempt_id)
    assert not requests


@pytest.mark.asyncio
@pytest.mark.parametrize("action", ["delete", "withdraw", "expire"])
async def test_late_transcript_discarded(world, action):
    student = await world.visitor()
    await student.allow(False, True)

    class Slow:
        async def transcribe(self, data, seconds):
            assert 0 < seconds <= 15
            if action == "delete":
                await world.services.sessions.delete_session(student.token)
            elif action == "expire":
                world.wait(days=14)
            else:
                await student.allow(False, False)
            return Transcript(text="word", language="en-IN")

    service = SpeechService(Store(world.path, lambda: world.now), Slow())
    with refuses("consent_required" if action == "withdraw" else "session_expired"):
        await service.transcribe(await student._context("voice"), INPUT)
    assert ("voice",) not in world.rows("activity_ids", "activity_id")


@pytest.mark.asyncio
@pytest.mark.parametrize("seconds,expected", [(30, 1), (31, 2), (60, 2)])
async def test_rest_duration(world, requests, seconds, expected):
    student = await world.visitor()
    await student.allow(False, True)
    service = SpeechService(Store(world.path, lambda: world.now), SarvamSpeech())
    world.wait(hours=1)
    result = await service.transcribe(await student._context("voice"), AudioInput(wav(FRAMES * seconds), "audio/wav"))
    assert result.text == " ".join(["बीज"] * expected)
    assert len(requests) == expected and all(len(req.content) < 30 * SECOND + 2048 for req in requests)
    assert await student.expires_at() == world.now + timedelta(days=14)


@pytest.mark.parametrize("data,media,code", [
    (b"fake", "audio/wav", "unsupported_media"), (SOUND[:-1], "audio/wav", "unsupported_media"),
    (SOUND, "audio/webm;codecs=opus", "unsupported_media"), (SOUND, "text/plain", "unsupported_media"),
    (wav(bytes(3200)), "audio/wav", "silence"), (wav(b""), "audio/wav", "silence"),
    (wav(FRAMES * 60 + b"xx"), "audio/wav", "audio_too_large"),
    (bytes(5 * 1024 * 1024 + 1), "audio/wav", "audio_too_large"),
    (SOUND[:24] + (8000).to_bytes(4, "little") + SOUND[28:], "audio/wav", "unsupported_media"),
    (SOUND[:34] + (12).to_bytes(2, "little") + SOUND[36:], "audio/wav", "unsupported_media"),
], ids=["fake", "short", "wrong-codec", "type", "quiet", "empty", "duration", "size", "rate", "depth"])
def test_audio_rejections(data, media, code):
    with pytest.raises(ServiceError, match=code):
        recording(data, media)


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="optional WebM support")
def test_decode_webm():
    clip = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-f", "wav", "-i", "pipe:0", "-c:a", "libopus", "-f", "webm", "pipe:1"],
        input=SOUND, stdout=subprocess.PIPE, check=True, timeout=5, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ).stdout
    assert len(recording(clip, "audio/webm;codecs=opus")) == SECOND


@pytest.mark.asyncio
@pytest.mark.parametrize("response,code", [
    (httpx.Response(429, headers={"Retry-After": "7"}), "rate_limited"),
    (httpx.Response(500), "unavailable"), (httpx.Response(200, text="private"), "unavailable"),
    (httpx.Response(200, json={"transcript": ""}), "silence"),
    (httpx.Response(200, json={"transcript": "word", "language_code": "../bad"}), "unavailable"),
    (httpx.ReadTimeout("private"), "speech_timeout"),
])
async def test_no_retries_or_renewal(world, requests, monkeypatch, response, code):
    student = await world.visitor()
    await student.allow(False, True)
    before = await student.expires_at()
    world.wait(hours=1)

    def fail(req):
        requests.append(req)
        if isinstance(response, Exception):
            raise response
        return response

    monkeypatch.setattr(httpx, "AsyncHTTPTransport", lambda **kw: httpx.MockTransport(fail))
    service = SpeechService(Store(world.path, lambda: world.now), SarvamSpeech())
    with refuses(code) as err:
        await service.transcribe(await student._context("speak"), INPUT)
    if code == "rate_limited":
        assert err.error.retry_after == 7
    assert len(requests) == 1 and await student.expires_at() == before


@pytest.mark.asyncio
@pytest.mark.parametrize("clips", [None, ["invalid"], ["dGVzdA=="], [], ["one", "two"]])
async def test_invalid_provider_audio_is_not_served(world, requests, monkeypatch, clips):
    student = await world.visitor()
    await student.allow(True, True)
    attempt = await student.answer((await student.ask())[0])
    before = await student.expires_at()
    world.wait(minutes=1)

    def bad(req):
        requests.append(req)
        return httpx.Response(200, json={"audios": clips})

    monkeypatch.setattr(httpx, "AsyncHTTPTransport", lambda **kw: httpx.MockTransport(bad))
    service = SpeechService(Store(world.path, lambda: world.now), SarvamSpeech())
    with refuses("unavailable"):
        await service.synthesize(await student._context("listen"), attempt.attempt_id)
    assert len(requests) == 1 and await student.expires_at() == before


@pytest.mark.asyncio
async def test_missing_key_and_expired_deadline_never_dispatch(requests, monkeypatch):
    monkeypatch.delenv("SARVAM_API_KEY", raising=False)
    with refuses("unavailable"):
        await SarvamSpeech().transcribe(SOUND, 15)
    with refuses("speech_timeout"):
        await SarvamSpeech().synthesize("Hint.", "en", 0)
    assert not requests
