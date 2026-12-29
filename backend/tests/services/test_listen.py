"""v0.12 question playback, real transactions and routes, local HTTP doubles only."""
import asyncio
import base64
import json
import time
from datetime import timedelta

import httpx
import pytest

from backend.app.api.requests import COOKIE
from backend.app.main import create_app
from backend.app.schemas.assessment import FEEDBACK_LANGUAGES
from backend.app.services.recordings import wav
from backend.tests.services.conftest import refuses
from backend.tests.services.test_private_books import add, configure, grant, remove, start

pytestmark = pytest.mark.asyncio
SOUND = wav(b"\0\x04\0\xfc" * 8000)
AUDIO = base64.b64encode(SOUND).decode("ascii")
WORDS = {"hi": "क्यों?", "bn": "কেন?", "gu": "શા માટે?", "kn": "ಏಕೆ?", "ml": "എന്തിന്?",
         "mr": "का?", "or": "କାହିଁକି?", "pa": "ਕਿਉਂ?", "ta": "ஏன்?", "te": "ఎందుకు?"}


def translation(text):
    return httpx.Response(200, json={"choices": [
        {"finish_reason": "stop", "message": {"role": "assistant", "content": text}}
    ]})


def enable(world, patch, handler):
    patch.setenv("SMRITI_LIVE_SPEECH", "1")
    patch.setenv("SMRITI_LIVE_CHAPTERS", "1")
    patch.setenv("SARVAM_API_KEY", "offline")
    patch.setattr(httpx, "AsyncHTTPTransport", lambda **kwargs: httpx.MockTransport(handler))
    configure(world, offline=False)


async def listen(s, q, language="en", key="listen"):
    return await s.world.services.speech.read_question(await s._context(key), q.challenge_id, language)


def learning(world):
    return [world.rows(t) for t in ("challenges", "attempts", "reviews", "submissions")]


@pytest.mark.parametrize("language", FEEDBACK_LANGUAGES)
async def test_route_contract_and_request_privacy(world, monkeypatch, language):
    calls = []
    units = 1 if language == "en" else 2

    def provider(req):
        for table in ("app_usage", "session_usage"):
            assert world.rows(table, "requests") == [(units,)]
        calls.append((req.url.path, json.loads(req.content)))
        if req.url.path == "/v2/chat/completions":
            return translation(WORDS[language])
        return httpx.Response(200, json={"audios": [AUDIO]})

    enable(world, monkeypatch, provider)
    s = await world.visitor(allow=False)
    await s.allow(False, True)
    q, _ = await s.ask()
    before = learning(world)
    world.wait(hours=1)
    origin = "https://reader.test"
    app = create_app(world.services.open, [origin])
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=origin + "/api/v1/",
                                 headers={"Origin": origin}) as client:
        client.cookies.set(COOKIE, s.token, domain="reader.test")
        path = f"challenges/{q.challenge_id}/listen"
        body = {"language": language}
        assert (await client.post(path, json=body)).status_code == 422
        response = await client.post(path, json=body, headers={"X-Activity-ID": "listen"})
        assert response.status_code == 200 and "set-cookie" in response.headers
    text = WORDS.get(language, q.question)
    assert response.json() == dict(challenge_id=q.challenge_id, question=text, audio=AUDIO, language=language)
    assert len(calls) == units
    code = "od-IN" if language == "or" else f"{language}-IN"
    if units == 2:
        path, request = calls[0]
        assert path == "/v2/chat/completions"
        assert set(request) == {"model", "messages", "stream", "max_tokens"}
        assert request["model"] == "gemma4"
        system, user = request["messages"]
        assert system["role"] == "system" and q.question not in system["content"]
        assert user == {"role": "user", "content": json.dumps(q.question)}
    assert calls[-1] == ("/text-to-speech", dict(model="bulbul:v3", text=text, language_code=code,
                                                 output_audio_codec="wav", speech_sample_rate=16000))
    assert learning(world) == before and not world.checked
    expires = await s.expires_at()
    assert expires == world.now + timedelta(days=14)
    world.wait(seconds=59)
    replay = await listen(s, q, language)
    assert replay.model_dump() == response.json() and AUDIO not in repr(replay)
    assert await s.expires_at() == expires
    world.wait(seconds=1)
    with refuses("request_conflict"):
        await listen(s, q, language)
    assert len(calls) == units
    for table in ("chapter_actions", "voice_requests"):
        assert text not in str(world.rows(table)) and AUDIO not in str(world.rows(table))


async def test_permissions_ownership_closed_and_conflicts(world, monkeypatch):
    calls = []

    def provider(req):
        calls.append(req)
        return httpx.Response(200, json={"audios": [AUDIO]})

    s = await world.visitor()
    q, _ = await s.ask()
    await s.answer(q)
    other, _ = await s.ask()
    await s.allow(False, True)
    configure(world)
    with refuses("unavailable"):
        await listen(s, q)
    enable(world, monkeypatch, provider)
    for student, question in [(await world.visitor(), q), (s, q.model_copy(update={"challenge_id": "unknown"}))]:
        with refuses("not_found"):
            await listen(student, question)
    for lang, key in [("fr", "a"), ("en", None), ("en", "bad id")]:
        with refuses("invalid_input"):
            await listen(s, q, lang, key)
    await s.allow(False, False)
    with refuses("consent_required"):
        await listen(s, q)
    assert not calls
    await s.allow(False, True)
    before = learning(world)
    assert (await listen(s, q)).question == q.question
    with refuses("request_conflict"):
        await listen(s, other)
    with refuses("request_conflict"):
        await listen(s, q, "hi")
    with refuses("request_conflict"):
        await world.services.challenges.reveal_answer(await s._context("listen"), q.challenge_id)
    assert len(calls) == 1 and before == learning(world)


@pytest.mark.parametrize("limit", ["SMRITI_SESSION_DAILY_REQUESTS", "SMRITI_APP_DAILY_REQUESTS"])
async def test_reserve_both_or_neither(world, monkeypatch, limit):
    monkeypatch.setenv(limit, "1")
    enable(world, monkeypatch, lambda _: pytest.fail("unexpected dispatch"))
    s = await world.visitor()
    await s.allow(False, True)
    with refuses("rate_limited"):
        await listen(s, (await s.ask())[0], "hi")
    assert not world.rows("app_usage") and not world.rows("session_usage") and not world.rows("voice_requests")


@pytest.mark.parametrize("failure", ["translation", "count", "audio", "silent"])
async def test_failure_never_returns_partial_reply_or_renews(world, monkeypatch, failure):
    calls = []

    def provider(req):
        calls.append(req.url.path)
        if req.url.path == "/v2/chat/completions":
            return translation({"translation": "wrong?", "count": "क्यों? कैसे?"}.get(failure, WORDS["hi"]))
        data = wav(bytes(3200)) if failure == "silent" else b"invalid"
        return httpx.Response(200, json={"audios": [base64.b64encode(data).decode()]})

    enable(world, monkeypatch, provider)
    s = await world.visitor()
    await s.allow(False, True)
    q, _ = await s.ask()
    expires = await s.expires_at()
    world.wait(hours=1)
    with refuses("unavailable"):
        await listen(s, q, "hi")
    assert len(calls) == (1 if failure in ("translation", "count") else 2)
    assert world.rows("app_usage", "requests") == [(2,)]
    assert not world.rows("voice_requests") and await s.expires_at() == expires


@pytest.mark.parametrize("change", ["none", "delete", "chapter", "speech", "switch"])
async def test_private_playback_rechecks_access(world, monkeypatch, change):
    configure(world)
    s = await world.visitor(allow=False)
    await s.allow(False, True)
    await grant(s)
    book = (await add(s)).book.book_id
    q = (await start(s, book)).challenge
    calls = []

    async def provider(req):
        calls.append(req.url.path)
        if req.url.path == "/v2/chat/completions":
            assert json.loads(req.content)["messages"][1]["content"] == json.dumps(q.question)
            if change == "chapter":
                await grant(s, False)
                await grant(s)
            return translation(WORDS["hi"])
        if change == "delete":
            await remove(s, book)
        elif change == "speech":
            await s.allow(False, False)
            await s.allow(False, True)
        elif change == "switch":
            monkeypatch.setenv("SMRITI_LIVE_SPEECH", "0")
        return httpx.Response(200, json={"audios": [AUDIO]})

    enable(world, monkeypatch, provider)
    monkeypatch.setenv("SMRITI_LIVE_CHAPTERS", "0")
    with refuses("unavailable"):
        await listen(s, q, "hi")
    monkeypatch.setenv("SMRITI_LIVE_CHAPTERS", "1")
    await grant(s, False)
    with refuses("consent_required"):
        await listen(s, q, "hi")
    await grant(s)
    assert not calls
    if change == "none":
        answer = await listen(s, q, "hi")
        assert answer.question == WORDS["hi"] and answer.audio == AUDIO
        await remove(s, book)
        with refuses("not_found"):
            await listen(s, q, "hi")
    else:
        with refuses({"delete": "not_found", "switch": "unavailable"}.get(change, "consent_required")):
            await listen(s, q, "hi")
    assert len(calls) == (1 if change == "chapter" else 2)
    assert not world.services.speech._store._voice_replies


async def test_shared_deadline_and_pending_duplicate(world, monkeypatch):
    seen = []
    s = await world.visitor()
    await s.allow(False, True)
    q, _ = await s.ask()

    async def provider(req):
        seen.append(req.extensions["timeout"]["read"])
        if req.url.path == "/v2/chat/completions":
            with refuses("in_progress"):
                await listen(s, q, "hi")
            await asyncio.sleep(0.01)
            return translation(WORDS["hi"])
        return httpx.Response(200, json={"audios": [AUDIO]})

    enable(world, monkeypatch, provider)
    ctx = await s._context("listen")
    ctx.deadline = time.monotonic() + 4
    await world.services.speech.read_question(ctx, q.challenge_id, "hi")
    assert 0 < seen[1] < seen[0] <= 4
    ctx = await s._context("late")
    ctx.deadline = time.monotonic() - 1
    with refuses("speech_timeout"):
        await world.services.speech.read_question(ctx, q.challenge_id, "hi")
    assert len(seen) == 2
