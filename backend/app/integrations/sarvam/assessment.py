"""Single-request Sarvam adapter. The caller checks consent and supplies a transport."""
import asyncio
import json
from typing import Any

import httpx
from pydantic import SecretStr

from ...intelligence.assessment import assess
from ...intelligence.prompts import PRISM, marking_request
from ...schemas.assessment import IDEA_ORDER, Assessment, ChapterAnswer, ChapterReply, ModelReply, SeedAnswer

_PRISM_ENDPOINT = "https://api.sarvam.ai/v2/systemone"
_CHAT_ENDPOINT = "https://api.sarvam.ai/v2/chat/completions"


class AssessmentError(Exception):
    """Safe failure for the future service layer. Never include provider content."""

    def __init__(self, code: str, retry_after: int | None = None):
        super().__init__(code)
        self.code = code
        self.retry_after = retry_after


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Repeated JSON key")
        result[key] = value
    return result


def _envelope(response: httpx.Response, invalid: str):
    if response.status_code == 429:
        delay = response.headers.get("Retry-After", "")
        seconds = int(delay) if delay.isascii() and delay.isdigit() and len(delay) <= 9 else 30
        raise AssessmentError("rate_limited", max(1, seconds))
    if response.status_code != 200:
        raise AssessmentError("unavailable")
    try:
        data = json.loads(response.content, object_pairs_hook=_unique_object)
        if not isinstance(data, dict) or "error" in data:
            raise ValueError
        return data
    except (ValueError, RecursionError):
        raise AssessmentError(invalid) from None


def _parse_prism(envelope, submission):
    # Match by wire ID, never by provider iteration order. Ignore scores and free text.
    chapter = isinstance(submission, ChapterAnswer)
    ids = [idea.idea_id for idea in submission.ideas] if chapter else IDEA_ORDER
    try:
        answers = envelope["answers"]
        if envelope["model"] != PRISM or not isinstance(answers, dict) or set(answers) != {"1", "2"}:
            raise ValueError
        judgments = []
        for n, idea_id in enumerate(ids, 1):
            item = answers[str(n)]
            if item["type"] != "choice":
                raise ValueError
            judgments.append({"idea_id": idea_id, "status": item["choice"]})
        if chapter:
            return ChapterReply(ideas=judgments)
        return assess(ModelReply(ideas=judgments), submission.feedback_language)
    except (ValueError, TypeError, KeyError):
        raise AssessmentError("unavailable") from None


def _parse_chat(envelope, schema, invalid, *, question_reply=False):
    try:
        choices = envelope["choices"]
        if not isinstance(choices, list) or len(choices) != 1:
            raise ValueError
        choice = choices[0]
        message = choice["message"]
        if message["role"] != "assistant" or message.get("refusal") or message.get("tool_calls"):
            raise ValueError
        content = message["content"]
        if question_reply and choice["finish_reason"] == "length":
            # Only close the outer object after a complete array and trailing blanks.
            text = content.rstrip()
            if text == content or not text.endswith("]"):
                raise ValueError
            content = text + "}"
        elif choice["finish_reason"] != "stop":
            raise ValueError
        return schema.model_validate(json.loads(content, object_pairs_hook=_unique_object))
    except (ValueError, TypeError, AttributeError, KeyError, RecursionError):
        raise AssessmentError(invalid) from None


async def assess_seed_answer(
    submission: SeedAnswer,
    *,
    api_key: SecretStr,
    transport: httpx.AsyncBaseTransport,
    remaining_seconds: float = 20,
) -> Assessment | ChapterReply:
    """Supply a non-retrying transport per call. This function owns and closes it."""
    budget = min(remaining_seconds, 20)
    if not budget > 0:
        raise AssessmentError("assessment_timeout")
    if not api_key.get_secret_value().strip():
        raise AssessmentError("unavailable")
    response = await _post(_PRISM_ENDPOINT, marking_request(submission), api_key, transport, budget,
                           "assessment_timeout")
    return _parse_prism(_envelope(response, "unavailable"), submission)


async def complete(payload, api_key, transport, budget, schema, *, invalid="unavailable",
                   timeout="assessment_timeout", question_reply=False):
    response = await _post(_CHAT_ENDPOINT, payload, api_key, transport, budget, timeout)
    return _parse_chat(_envelope(response, invalid), schema, invalid, question_reply=question_reply)


async def _post(endpoint, payload, api_key, transport, budget, timeout):
    try:
        async with asyncio.timeout(budget):
            async with httpx.AsyncClient(
                transport=transport, timeout=budget, follow_redirects=False, trust_env=False
            ) as client:
                return await client.post(
                    endpoint,
                    headers={"api-subscription-key": api_key.get_secret_value()},
                    json=payload,
                )
    except (TimeoutError, httpx.TimeoutException):
        raise AssessmentError(timeout) from None
    except httpx.RequestError:
        raise AssessmentError("unavailable") from None
