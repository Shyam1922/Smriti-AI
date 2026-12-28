"""One student-confirmed printed page. Only activity and quota accounting persist."""
import hashlib
import os
import time

from ..core.errors import ServiceError
from ..core.settings import ConfigurationError, load_sarvam_api_key
from ..integrations.sarvam.scans import parse_page
from ..schemas.assessment import FEEDBACK_LANGUAGES
from ..schemas.records import ScanPage
from .chapter_state import bind
from .store import Context, Store
from .usage import reserve


def scans_enabled() -> bool:
    return os.environ.get("SMRITI_LIVE_SCANS") == "1" and os.environ.get("SMRITI_LIVE_CHAPTERS") == "1"


def _jpeg(image: bytes) -> bool:
    """Check JPEG framing and segment lengths through the first scan, without decoding pixels."""
    if not image.startswith(b"\xff\xd8") or not image.endswith(b"\xff\xd9"):
        return False
    pos, frame = 2, False
    while pos < len(image) - 2 and image[pos] == 255:
        while pos < len(image) and image[pos] == 255:
            pos += 1
        if pos + 3 > len(image) - 2:
            return False
        marker = image[pos]
        size = int.from_bytes(image[pos+1:pos+3], "big")
        end = pos + 1 + size
        if size < 2 or end > len(image) - 2 or marker in (0, 0xD8, 0xD9):
            return False
        if marker in (0xC0, 0xC1, 0xC2):
            if size < 11 or size != 8 + 3 * image[pos+8]:
                return False
            frame = image[pos+4:pos+6] != b"\0\0" and image[pos+6:pos+8] != b"\0\0"
        if marker == 0xDA:
            return frame and size >= 8 and size == 6 + 2 * image[pos+3] and end < len(image) - 2
        pos = end
    return False


class ScanService:
    def __init__(self, store: Store):
        self._store = store

    async def read_page(self, ctx: Context, language: str, image: bytes) -> ScanPage:
        deadline = min(ctx.deadline, time.monotonic() + 20)
        if language not in FEEDBACK_LANGUAGES or not ctx.activity_id:
            raise ServiceError("invalid_input")
        if len(image) > 3 * 1024 * 1024:
            raise ServiceError("image_too_large")
        if not _jpeg(image):
            raise ServiceError("unsupported_media")

        def prepare(v):
            if not scans_enabled():
                raise ServiceError("unavailable")
            # Only bind the activity, never the image, its hash, language or OCR output.
            if bind(v, "scan"):
                raise ServiceError("request_conflict")
            try:
                key = load_sarvam_api_key()
            except ConfigurationError:
                raise ServiceError("unavailable") from None
            if time.monotonic() >= deadline:
                raise ServiceError("scan_timeout")
            reserve(v)
            return key

        digest = hashlib.sha256(f"{ctx.session_id}\0{ctx.activity_id}\0{language}\0".encode())
        digest.update(image)
        key = await self._store.visit(ctx, prepare)
        result = await parse_page(image, language, digest.hexdigest(), key, deadline - time.monotonic())

        def finish(v):
            if time.monotonic() >= deadline:
                raise ServiceError("scan_timeout")
            v.chapter_action = True
            v.renew()

        await self._store.visit(ctx, finish)
        return result
