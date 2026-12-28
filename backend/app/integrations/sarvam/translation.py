"""One optional English hint translation. Invalid output leaves the local fallback intact."""
import asyncio
import unicodedata

import httpx
from pydantic import SecretStr

_SCRIPTS = {
    "en": "LATIN", "hi": "DEVANAGARI",
    "bn": "BENGALI", "gu": "GUJARATI", "kn": "KANNADA", "ml": "MALAYALAM",
    "mr": "DEVANAGARI", "or": "ORIYA", "pa": "GURMUKHI", "ta": "TAMIL", "te": "TELUGU",
}


def provider_code(tag: str) -> str:
    return "od-IN" if tag == "or" else f"{tag}-IN"


def checked_hint(value: object, tag: str) -> str | None:
    return checked_text(value, tag, 400)


def checked_text(value: object, tag: str, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not 1 <= len(text) <= limit or not text.isprintable():
        return None
    letters = [c for c in text if c.isalpha()]
    prefix = _SCRIPTS[tag] + " "
    matching = sum(unicodedata.name(c, "").startswith(prefix) for c in letters)
    return text if 2 * matching > len(letters) else None


async def translate_hint(hint: str, tag: str, key: SecretStr, seconds: float) -> str | None:
    if seconds <= 0 or tag in ("en", "hi") or tag not in _SCRIPTS:
        return None
    budget = min(seconds, 6.0)
    try:
        async with asyncio.timeout(budget):
            async with httpx.AsyncClient(
                transport=httpx.AsyncHTTPTransport(retries=0, trust_env=False),
                follow_redirects=False, timeout=budget, trust_env=False,
            ) as client:
                response = await client.post(
                    "https://api.sarvam.ai/translate",
                    headers={"api-subscription-key": key.get_secret_value()},
                    json={"input": hint, "source_language_code": "en-IN",
                          "target_language_code": provider_code(tag), "model": "mayura:v1", "mode": "formal"},
                )
            if response.status_code == 200:
                data = response.json()
                if isinstance(data, dict):
                    return checked_hint(data.get("translated_text"), tag)
    except (TimeoutError, httpx.HTTPError, ValueError, RecursionError):
        return None
    return None
