"""v0.8, isolated SQLite and mock HTTP only."""
import asyncio
import json
import time

import httpx
import pytest

from backend.app.integrations.sarvam.translation import checked_hint
from backend.app.intelligence.feedback_words import WORDS
from backend.app.services.assessment import ask_sarvam
from backend.tests.services.conftest import COMPLETE, PARTIAL, UNCERTAIN, refuses
from backend.tests.services.test_private_books import add, configure, grant, mock_writer, start


@pytest.mark.parametrize("text", [None, {}, 12, "", " । ", "१२३", "কa", "ককabc", "ক\nক", "ক"*401, "தமிழ்"])
def test_reject_bad_text(text):
    assert checked_hint(text, "bn") is None


def test_trim_before_checking_length_and_count_only_letters():
    assert checked_hint("  " + "ক"*400 + "  ", "bn") == "ক"*400
    assert checked_hint(" ককa1234! ", "bn") == "ককa1234!"


async def setup_book(world, patch, tag, *, result=PARTIAL, failure=None):
    calls = []
    for flag in ("SMRITI_LIVE_CHECKS", "SMRITI_LIVE_CHAPTERS"):
        patch.setenv(flag, "1")
    patch.setenv("SARVAM_API_KEY", "mock-only")
    patch.setenv("SMRITI_SESSION_DAILY_REQUESTS", "2" if failure == "limit" else "20")
    patch.setenv("SMRITI_APP_DAILY_REQUESTS", "2" if failure == "app_limit" else "20")

    async def reply(request):
        calls.append(request.url.path)
        assert request.headers["api-subscription-key"] == "mock-only"
        if request.url.path == "/v2/systemone":
            if failure in ("revoke", "restore"):
                await grant(student, False)
                if failure == "restore":
                    await grant(student, True)
            if failure == "text":
                await student.allow(False)
            if failure == "expired":
                world.wait(seconds=31)
            return httpx.Response(200, json={"model": "sarvam-prism", "answers": {
                str(n): {"type": "choice", "choice": status} for n, status in enumerate(result, 1)}})
        assert str(request.url) == "https://api.sarvam.ai/translate" and request.method == "POST"
        assert max(request.extensions["timeout"].values()) <= 6
        assert json.loads(request.content) == {
            "input": "Consider its destination." if result[0] == "covered" else "Think below ground.",
            "model": "mayura:v1", "mode": "formal", "source_language_code": "en-IN",
            "target_language_code": "od-IN" if tag == "or" else f"{tag}-IN",
        }
        assert world.rows("session_usage", "requests") == [(3,)]
        if failure == "timeout":
            raise httpx.ReadTimeout("timeout")
        if failure == "stall":
            await asyncio.Event().wait()
        if failure == "redirect":
            return httpx.Response(307, headers={"Location": "https://example.invalid"})
        if failure == "429":
            return httpx.Response(429)
        if failure == "broken":
            return httpx.Response(200, content=b"bad")
        if failure == "during":
            await grant(student, False)
        text = "wrong script" if failure == "script" else WORDS[tag]["storage"]
        return httpx.Response(200, json={"translated_text": "  " + text + "  "})

    def transport(**options):
        assert options["retries"] == 0
        return httpx.MockTransport(reply)

    patch.setattr(httpx, "AsyncHTTPTransport", transport)
    configure(world, offline=False, check=ask_sarvam, generate=mock_writer([]))
    student = await world.visitor()
    book = (await add(student, text="Roots absorb water. Water reaches leaves.")).book.book_id
    await grant(student)
    question = (await start(student, book)).challenge
    assert world.rows("app_usage", "requests") == [(1,)]  # generation
    return student, question, calls


@pytest.mark.asyncio
@pytest.mark.parametrize("tag", ["en", "hi", *WORDS])
async def test_saved_partial_and_replay(world, monkeypatch, tag):
    student, q, calls = await setup_book(world, monkeypatch, tag)
    args = dict(id="one", language=tag, text="Student answer")
    grade = await student.answer(q, **args)
    assert grade.language == tag and grade.result == "partial"
    assert grade == await student.answer(q, **args)
    if tag in WORDS:
        assert grade.hint == WORDS[tag]["storage"]
        assert [i.message for i in grade.ideas] == [WORDS[tag][k] for k in PARTIAL]
        assert calls == ["/v2/systemone", "/translate"]
    else:
        assert grade.hint == ("Consider its destination." if tag == "en" else "मंज़िल पर ध्यान दें।")
        assert calls == ["/v2/systemone"]
    assert len(world.rows("attempts")) == 1
    assert world.rows("app_usage", "requests") == [(1 + len(calls),)]


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", ["limit", "app_limit", "timeout", "redirect", "429", "broken", "script"])
async def test_fallback_is_final(world, monkeypatch, failure):
    student, q, calls = await setup_book(world, monkeypatch, "ta", failure=failure)
    grade = await student.answer(q, language="ta", id="one")
    assert grade.result == "partial" and grade.hint == WORDS["ta"]["fallback"]
    assert grade == await student.answer(q, language="ta", id="one")
    assert calls == (["/v2/systemone"] if "limit" in failure else ["/v2/systemone", "/translate"])
    assert world.rows("app_usage", "requests") == [(1 + len(calls),)]


@pytest.mark.asyncio
@pytest.mark.parametrize("failure", ["revoke", "restore", "text", "expired", "during"])
async def test_recheck_authority(world, monkeypatch, failure):
    student, q, calls = await setup_book(world, monkeypatch, "ta", failure=failure)
    with refuses("assessment_timeout" if failure == "expired" else "consent_required"):
        await student.answer(q, language="ta")
    assert calls == (["/v2/systemone", "/translate"] if failure == "during" else ["/v2/systemone"])
    assert not world.rows("attempts")


@pytest.mark.asyncio
@pytest.mark.parametrize("result", [COMPLETE, UNCERTAIN, ("contradicted", "missing")])
async def test_private_results(world, monkeypatch, result):
    student, q, calls = await setup_book(world, monkeypatch, "bn", result=result)
    grade = await student.answer(q, language="bn")
    assert [i.message for i in grade.ideas] == [WORDS["bn"][k] for k in result]
    expected = {COMPLETE: None, UNCERTAIN: WORDS["bn"]["clarify"]}
    assert grade.hint == expected.get(result, WORDS["bn"]["storage"])
    assert world.rows("session_usage", "requests") == [(2 if result in expected else 3,)]


@pytest.mark.asyncio
async def test_practice_and_sample(world, monkeypatch):
    monkeypatch.setattr(httpx, "AsyncHTTPTransport", lambda **kw: pytest.fail("network"))
    configure(world)
    student = await world.visitor()
    book = (await add(student)).book.book_id
    await grant(student)
    q = (await start(student, book)).challenge
    grade = await student.answer(q, text="forgot", language="mr")
    assert grade.hint == WORDS["mr"]["fallback"]
    sample, _ = await student.ask()
    for status, key in [(("missing", "covered"), "storage"), (PARTIAL, "germination"), (UNCERTAIN, "clarify")]:
        assert (await student.answer(sample, status, language="mr")).hint == WORDS["mr"][key]
    assert not world.rows("session_usage")


@pytest.mark.asyncio
async def test_stalled_translation_leaves_time_to_save(world, monkeypatch):
    student, q, calls = await setup_book(world, monkeypatch, "ta", failure="stall")
    ctx = await student._context("one")
    ctx.deadline = time.monotonic() + 1
    grade = await world.services.assessment.submit_attempt(ctx, q.challenge_id, "one", "forgot", False, "ta")
    assert calls == ["/v2/systemone", "/translate"]
    assert grade.hint == WORDS["ta"]["fallback"]
