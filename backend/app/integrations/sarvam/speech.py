"""One authenticated Sarvam REST request per call. No redirects or retries."""
import asyncio
import base64
import json
import re

import httpx
from pydantic import SecretStr

from ...core.errors import ServiceError
from ...core.settings import ConfigurationError, load_sarvam_api_key
from ...schemas.assessment import FEEDBACK_LANGUAGES
from ...schemas.records import Transcript
from .translation import provider_code


class SarvamSpeech:
    def __init__(self, key: SecretStr | None = None):
        self._key = key

    def configured(self) -> "SarvamSpeech":
        """Resolve once for this request, before reserving either quota."""
        try:
            return SarvamSpeech(self._key if self._key is not None else load_sarvam_api_key())
        except ConfigurationError:
            raise ServiceError("unavailable") from None

    async def _post(self, endpoint: str, seconds: float, **payload) -> dict:
        if seconds <= 0:
            raise ServiceError("speech_timeout")
        try:
            key = self._key if self._key is not None else load_sarvam_api_key()
            async with asyncio.timeout(seconds), httpx.AsyncClient(
                base_url="https://api.sarvam.ai", timeout=seconds, trust_env=False,
                transport=httpx.AsyncHTTPTransport(retries=0, trust_env=False),
            ) as client:
                async with client.stream(
                    "POST", endpoint, headers={"api-subscription-key": key.get_secret_value()}, **payload
                ) as response:
                    if response.status_code == 429:
                        delay = response.headers.get("Retry-After", "")
                        wait = int(delay) if re.fullmatch("[0-9]{1,9}", delay) else 30
                        raise ServiceError("rate_limited", max(1, wait))
                    if response.status_code != 200:
                        raise ServiceError("unavailable")
                    body = bytearray()
                    async for block in response.aiter_bytes():
                        if len(body) + len(block) > 3 * 1024 * 1024:
                            raise ServiceError("unavailable")
                        body.extend(block)
                    result = json.loads(body)
                    if not isinstance(result, dict) or "error" in result:
                        raise ServiceError("unavailable")
                    return result
        except (TimeoutError, httpx.TimeoutException):
            raise ServiceError("speech_timeout") from None
        except (ConfigurationError, httpx.HTTPError, ValueError, RecursionError):
            raise ServiceError("unavailable") from None

    async def transcribe(self, audio: bytes, seconds: float) -> Transcript:
        reply = await self._post(
            "/speech-to-text", seconds,
            files={"file": ("answer.wav", audio, "audio/wav")},
            data={"model": "saaras:v4", "mode": "transcribe", "language_code": "unknown"},
        )
        text, language = reply.get("transcript"), reply.get("language_code")
        if not isinstance(text, str) or len(text) > 2000 or any(
            not c.isprintable() and not c.isspace() and c not in "\u200c\u200d" for c in text
        ):
            raise ServiceError("unavailable")
        if not text.strip():
            raise ServiceError("silence")
        if language is None:
            language = "und"
        if not isinstance(language, str) or not re.fullmatch(r"[a-z]{2,3}(?:-[A-Za-z]{2,4})?", language):
            raise ServiceError("unavailable")
        return Transcript(text=text.strip(), language=language)

    async def synthesize(self, text: str, language: str, seconds: float) -> bytes:
        if language not in FEEDBACK_LANGUAGES or not text.strip() or len(text) > 2500:
            raise ServiceError("unavailable")
        reply = await self._post(
            "/text-to-speech", seconds,
            json={"model": "bulbul:v3", "language_code": provider_code(language), "text": text,
                  "speech_sample_rate": 16000, "output_audio_codec": "wav"},
        )
        clips = reply.get("audios")
        if not isinstance(clips, list) or len(clips) != 1 or not isinstance(clips[0], str):
            raise ServiceError("unavailable")
        try:
            return base64.b64decode(clips[0], validate=True)
        except ValueError:
            raise ServiceError("unavailable") from None
