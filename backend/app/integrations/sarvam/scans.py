"""Single-page Parse adapter. Never expose provider bodies, links, or job identifiers."""
import asyncio
import re
import unicodedata

import httpx
from pydantic import SecretStr

from ...core.errors import ServiceError
from ...schemas.records import ScanPage
from .translation import provider_code

_TEXT = frozenset({
    "headline", "title", "section-title", "paragraph", "list", "list-item",
    "ordered-list", "unordered-list", "quote", "block-quote", "blockquote",
})
_WAITING = {"accepted", "pending", "queued", "processing", "in_progress", "running", "submitted", "created"}
_SUCCESS = {"completed", "partially_completed"}


def _body(response: httpx.Response, *, upload=False) -> dict:
    if response.status_code == 429:
        delay = response.headers.get("Retry-After", "")
        seconds = int(delay) if re.fullmatch(r"[0-9]{1,9}", delay) else 30
        raise ServiceError("rate_limited", max(1, seconds))
    if response.status_code not in ((200, 201, 202) if upload else (200,)):
        raise ServiceError("unavailable")
    data = response.json()
    if not isinstance(data, dict) or "error" in data:
        raise ServiceError("unavailable")
    return data


def extract_page(data: dict) -> ScanPage:
    """Use only a single successful page. No fallback to generated descriptions."""
    documents = data.get("documents")
    if (data.get("status", "completed") not in _SUCCESS or not isinstance(documents, list)
            or len(documents) != 1 or not isinstance(documents[0], dict)):
        raise ServiceError("unavailable")
    doc = documents[0]
    pages = doc.get("pages")
    if (doc.get("status", "completed") not in _SUCCESS or not isinstance(pages, list)
            or len(pages) != 1 or not isinstance(pages[0], dict)):
        raise ServiceError("unavailable")
    page = pages[0]
    blocks = page.get("blocks")
    if page.get("status", "completed") != "completed" or not isinstance(blocks, list):
        raise ServiceError("unavailable")
    kept = []
    for block in blocks:
        if not isinstance(block, dict) or block.get("layout_tag") not in _TEXT:
            continue
        order, text = block.get("reading_order"), block.get("text")
        if type(order) is not int or not isinstance(text, str) or not text.strip():
            continue
        if any(unicodedata.category(c) in ("Cs", "Cc") and c not in "\n\r\t" for c in text):
            continue
        kept.append((order, text.strip()))
    kept.sort(key=lambda pair: pair[0])
    return ScanPage(text="\n\n".join(text for _, text in kept), left_out=len(blocks) - len(kept))


async def parse_page(image: bytes, language: str, receipt: str, key: SecretStr, seconds: float) -> ScanPage:
    if seconds <= 0:
        raise ServiceError("scan_timeout")
    try:
        async with asyncio.timeout(min(20, seconds)), httpx.AsyncClient(
            base_url="https://api.sarvam.ai/doc-ai/v1/job/",
            transport=httpx.AsyncHTTPTransport(retries=0, trust_env=False),
            timeout=min(20, seconds), trust_env=False, follow_redirects=False,
            headers={"api-subscription-key": key.get_secret_value()},
        ) as client:
            sent = await client.post(
                "parse", headers={"Idempotency-Key": receipt},
                files={"file": ("page.jpg", image, "image/jpeg")},
                data={"language": provider_code(language), "output_format": "json", "content_type": "printed"},
            )
            job = _body(sent, upload=True)["job_id"]
            if not isinstance(job, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,160}", job):
                raise ServiceError("unavailable")
            while True:
                await asyncio.sleep(1)
                state = _body(await client.get(f"{job}/status"))
                if state.get("job_id", job) != job:
                    raise ServiceError("unavailable")
                if state["status"] in _SUCCESS:
                    break
                if state["status"] not in _WAITING:
                    raise ServiceError("unavailable")
            result = _body(await client.get(f"{job}/results"))
            if result.get("job_id", job) != job:
                raise ServiceError("unavailable")
            return extract_page(result)
    except (TimeoutError, httpx.TimeoutException):
        raise ServiceError("scan_timeout") from None
    except (httpx.HTTPError, ValueError, KeyError, TypeError, RecursionError):
        raise ServiceError("unavailable") from None
