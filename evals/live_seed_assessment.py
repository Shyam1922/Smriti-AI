"""Run from the repository root with python -m evals.live_seed_assessment --live.

Each explicit invocation can incur one charge. Never retry automatically.
"""
import argparse
import asyncio
import json
from time import perf_counter

import httpx
from pydantic import SecretStr

from backend.app.core.settings import ConfigurationError, load_sarvam_api_key
from backend.app.integrations.sarvam.assessment import AssessmentError, assess_seed_answer
from backend.app.intelligence.prompts import marking_request
from backend.app.schemas.assessment import SeedAnswer

ANSWER = "Seeds ko thandi aur sukhi jagah par rakhte hain taaki woh jaldi kharab na hon."
EXPECTED = {"storage": "covered", "germination": "missing"}


class SingleRequest(httpx.AsyncBaseTransport):
    """Limit dispatch and collect only non-sensitive response metrics."""

    def __init__(self, inner: httpx.AsyncBaseTransport):
        self.inner = inner
        self.metrics = {"requests": 0}

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content)
        # Small fixed sample only. Body bytes are a guard against input growth,
        # not a tokenizer or a provider-enforced spending cap.
        if (
            self.metrics["requests"]
            or request.method != "POST"
            or str(request.url) != "https://api.sarvam.ai/v2/systemone"
            or len(request.content) > 8192
            or payload.get("model") != "sarvam-prism"
            or payload != marking_request(SeedAnswer(answer=ANSWER))
        ):
            raise AssessmentError("request_blocked")
        self.metrics.update(requests=1, body_bytes=len(request.content))
        response = await self.inner.handle_async_request(request)
        self.metrics["http_status"] = response.status_code
        await response.aread()
        if response.status_code == 200:
            try:
                usage = response.json().get("usage") or {}
                tokens = usage.get("input_tokens")
            except (ValueError, AttributeError, RecursionError):
                return response  # The adapter handles invalid envelopes.
            if type(tokens) is int and 0 <= tokens <= 131072:
                # CL-167 estimate for Prism input, not a billing receipt.
                self.metrics.update(input_tokens=tokens, estimated_inr=4 * tokens / 1_000_000)
        return response

    async def aclose(self):
        await self.inner.aclose()


async def evaluate(key: SecretStr, transport: httpx.AsyncBaseTransport) -> dict:
    once = SingleRequest(transport)
    report = once.metrics
    started = perf_counter()
    try:
        grade = await assess_seed_answer(
            SeedAnswer(answer=ANSWER), api_key=key, transport=once, remaining_seconds=20
        )
    except AssessmentError as exc:
        report["error"] = exc.code
    except Exception:
        # Never output a raw provider exception, request headers or response body.
        report["error"] = "evaluation_failed"
    else:
        report["assessment"] = grade.model_dump()
        report["matches_expected"] = (
            {i.idea_id: i.status for i in grade.ideas} == EXPECTED
            and grade.result == "partial" and grade.retry_allowed and bool(grade.hint)
        )
    report["elapsed_ms"] = round((perf_counter() - started) * 1000)
    return report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--live", action="store_true", required=True)
    parser.parse_args()
    try:
        key = load_sarvam_api_key()
    except ConfigurationError:
        print('{"requests": 0, "error": "configuration_required"}')
        return 2
    transport = httpx.AsyncHTTPTransport(retries=0, trust_env=False)
    report = asyncio.run(evaluate(key, transport))
    print(json.dumps({"mode": "live", **report}, indent=2))
    return 0 if report.get("matches_expected") else 1


if __name__ == "__main__":
    raise SystemExit(main())
