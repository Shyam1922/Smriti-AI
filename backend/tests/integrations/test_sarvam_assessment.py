import asyncio
import json

import httpx
import pytest
from pydantic import SecretStr

from backend.app.integrations.sarvam.assessment import AssessmentError, assess_seed_answer
from backend.app.schemas.assessment import SeedAnswer

pytestmark = pytest.mark.asyncio
FIRST = {"idea_id": "storage", "status": "covered"}
SECOND = {"idea_id": "germination", "status": "missing"}
VALID = json.dumps({"ideas": [FIRST, SECOND]})
ANSWER = SeedAnswer(answer="Synthetic student input")
KEY = SecretStr("offline-placeholder")


def envelope(content=VALID, finish="stop", **extra):
    return {"choices": [{
        "finish_reason": finish, "message": {"role": "assistant", "content": content, **extra}
    }]}


async def run(handler, budget=20, key=KEY):
    return await assess_seed_answer(
        ANSWER, api_key=key, transport=httpx.MockTransport(handler), remaining_seconds=budget
    )


@pytest.mark.parametrize("budget", [3, 20, 90])
async def test_request_and_feedback(budget):
    requests = []

    def respond(request):
        requests.append(request)
        return httpx.Response(200, json=envelope())

    result = await run(respond, budget)
    request, = requests
    assert request.method == "POST"
    assert str(request.url) == "https://api.sarvam.ai/v2/chat/completions"
    assert request.headers["api-subscription-key"] == "offline-placeholder"
    assert set(request.extensions["timeout"].values()) == {min(budget, 20)}
    payload = json.loads(request.content)
    assert payload["model"] == "sarvam-105b"
    assert payload["reasoning_effort"] is None
    assert payload["temperature"] == 0
    assert payload["max_tokens"] == 256
    assert payload["stream"] is False
    assert payload["response_format"]["type"] == "json_schema"
    config = payload["response_format"]["json_schema"]
    assert config["strict"] is True
    schema = config["schema"]
    assert schema["additionalProperties"] is False
    assert schema["properties"]["ideas"]["minItems"] == 2
    assert schema["properties"]["ideas"]["maxItems"] == 2
    assert schema["$defs"]["Judgment"]["additionalProperties"] is False
    assert json.loads(payload["messages"][1]["content"])["answer"] == ANSWER.answer
    assert "offline-placeholder" not in request.content.decode()
    assert result.result == "partial" and result.retry_allowed
    assert ANSWER.answer not in result.model_dump_json()


@pytest.mark.parametrize("body", [
    {}, {"choices": []}, {"choices": [None]}, {"choices": envelope()["choices"] * 2},
    {**envelope(), "error": "bad"}, envelope(finish="length"), envelope(finish="tool_calls"),
    envelope(refusal="declined"), envelope(tool_calls=["ignored"]), envelope(None),
    envelope(role="user"), envelope(role=None),
    envelope("invalid"), envelope(""), envelope("[]"), envelope("null"), envelope("true"),
    envelope('{"ideas":[],"ideas":' + json.dumps([FIRST, SECOND]) + '}'),
    envelope(json.dumps({"ideas": [FIRST, SECOND], "result": "complete"})),
    *[envelope(json.dumps({"ideas": ideas})) for ideas in [
        [], [FIRST], [FIRST, FIRST], [SECOND, SECOND], [FIRST, SECOND, FIRST],
        [FIRST, {**SECOND, "idea_id": "unrelated"}], [FIRST, {"idea_id": "germination"}],
        [FIRST, {**SECOND, "status": "correct"}], [FIRST, {**SECOND, "status": 1}],
        [FIRST, {**SECOND, "message": "reveal the book"}],
    ]],
])
async def test_unusable_reply_never_grades(body):
    with pytest.raises(AssessmentError, match="^unavailable$"):
        await run(lambda request: httpx.Response(200, json=body))


@pytest.mark.parametrize("outcome,code,delay", [
    (httpx.Response(200, content=b"broken"), "unavailable", None),
    (httpx.Response(302, headers={"Location": "https://example.invalid"}), "unavailable", None),
    (httpx.Response(403), "unavailable", None),
    (httpx.Response(429, headers={"Retry-After": "12"}), "rate_limited", 12),
    (httpx.Response(429, headers={"Retry-After": "bad"}), "rate_limited", 30),
    (httpx.Response(503, text="private failure"), "unavailable", None),
    (httpx.ConnectError("private failure"), "unavailable", None),
    (httpx.ReadTimeout("private failure"), "assessment_timeout", None),
])
async def test_safe_failure_without_retry(outcome, code, delay):
    calls = []

    def respond(request):
        calls.append(request)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome

    with pytest.raises(AssessmentError) as caught:
        await run(respond)
    assert len(calls) == 1
    assert str(caught.value) == caught.value.code == code
    assert caught.value.retry_after == delay


async def test_deadline_cancels_stalled_transport():
    async def stall(request):
        await asyncio.Event().wait()

    with pytest.raises(AssessmentError, match="assessment_timeout"):
        await asyncio.wait_for(run(stall, 0.05), timeout=2)


@pytest.mark.parametrize("budget,key,code", [
    (0, KEY, "assessment_timeout"), (-1, KEY, "assessment_timeout"),
    (20, SecretStr(" "), "unavailable"),
])
async def test_no_dispatch(budget, key, code):
    with pytest.raises(AssessmentError, match=code):
        await run(lambda request: pytest.fail("unexpected dispatch"), budget, key)
