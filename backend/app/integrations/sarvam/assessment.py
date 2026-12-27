"""Single-request Sarvam adapter. The caller checks consent and supplies a transport."""
import asyncio
import json
from typing import Any

import httpx
from pydantic import SecretStr

from ...intelligence.assessment import assess
from ...intelligence.prompts import messages
from ...schemas.assessment import Assessment, ChapterAnswer, ChapterReply, ModelReply, SeedAnswer

_ENDPOINT = "https://api.sarvam.ai/v2/chat/completions"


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


def _parse(response: httpx.Response, schema=ModelReply, invalid="unavailable"):
    if response.status_code == 429:
        delay = response.headers.get("Retry-After", "")
        seconds = int(delay) if delay.isascii() and delay.isdigit() and len(delay) <= 9 else 30
        raise AssessmentError("rate_limited", max(1, seconds))
    if response.status_code != 200:
        raise AssessmentError("unavailable")
    try:
        envelope = json.loads(response.content, object_pairs_hook=_unique_object)
        choices = envelope["choices"]
        if not isinstance(choices, list) or len(choices) != 1 or "error" in envelope:
            raise ValueError
        choice = choices[0]
        message = choice["message"]
        if (
            choice["finish_reason"] != "stop"
            or message["role"] != "assistant"
            or message.get("refusal")
            or message.get("tool_calls")
        ):
            raise ValueError
        content = message["content"]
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
    payload = {
        "model": "sarvam-105b",
        "messages": messages(submission),
        "reasoning_effort": None,
        "temperature": 0,
        "max_tokens": 256,
        "stream": False,
        "response_format": {
            "type": "json_schema",
            "json_schema": {
                "name": "seed_assessment",
                "strict": True,
                "schema": ModelReply.model_json_schema(),
            },
        },
    }
    if isinstance(submission, ChapterAnswer):
        output = payload["response_format"]["json_schema"]
        output["name"] = "chapter_assessment"
        output["schema"] = ChapterReply.model_json_schema()
        output["schema"]["$defs"]["ChapterJudgment"]["properties"]["idea_id"]["enum"] = [
            idea.idea_id for idea in submission.ideas
        ]
        return await complete(payload, api_key, transport, budget, ChapterReply)
    return assess(await complete(payload, api_key, transport, budget, ModelReply))


async def complete(payload, api_key, transport, budget, schema, *, invalid="unavailable", timeout="assessment_timeout"):
    try:
        async with asyncio.timeout(budget):
            async with httpx.AsyncClient(
                transport=transport, timeout=budget, follow_redirects=False, trust_env=False
            ) as client:
                response = await client.post(
                    _ENDPOINT,
                    headers={"api-subscription-key": api_key.get_secret_value()},
                    json=payload,
                )
    except (TimeoutError, httpx.TimeoutException):
        raise AssessmentError(timeout) from None
    except httpx.RequestError:
        raise AssessmentError("unavailable") from None
    return _parse(response, schema, invalid)
