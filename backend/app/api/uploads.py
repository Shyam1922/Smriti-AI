"""Reads the one recording or page picture a student uploads. A form with a single file needs no extra package."""
import asyncio
import time
from email.message import Message
from email.parser import BytesHeaderParser

from fastapi import Request

from ..core.errors import ServiceError
from .services import AudioInput

MAX_AUDIO_BYTES = 5 * 1024 * 1024
# The form's own lines around the recording. Browsers use about 200 bytes.
_MAX_EXTRA_BYTES = 4096
MAX_IMAGE_BYTES = 3 * 1024 * 1024


async def read_audio(request: Request) -> AudioInput:
    """The file in the form field `audio`. The service checks what is inside it."""
    header = Message()
    header["Content-Type"] = request.headers.get("Content-Type", "")
    if header.get_content_type() != "multipart/form-data":
        raise ServiceError("unsupported_media")
    boundary = header.get_boundary("").encode("latin-1", "replace")
    if not 1 <= len(boundary) <= 70:
        raise ServiceError("invalid_input")

    form = bytearray()
    async for chunk in request.stream():
        form += chunk
        if len(form) > MAX_AUDIO_BYTES + _MAX_EXTRA_BYTES:
            raise ServiceError("audio_too_large")

    data, media_type = _only_file(bytes(form), b"--" + boundary)
    if len(data) > MAX_AUDIO_BYTES:
        raise ServiceError("audio_too_large")
    return AudioInput(data, media_type)


async def read_image(request: Request, deadline: float) -> bytes:
    """The body is the JPEG of one page. The service checks what is inside it.

    A slow or stalled upload ends at the request's deadline, before anything is counted or sent on.
    """
    media_type = request.headers.get("Content-Type", "").partition(";")[0]
    if media_type.strip().lower() != "image/jpeg":
        raise ServiceError("unsupported_media")
    image = bytearray()
    try:
        async with asyncio.timeout(deadline - time.monotonic()):
            async for chunk in request.stream():
                image += chunk
                if len(image) > MAX_IMAGE_BYTES:
                    raise ServiceError("image_too_large")
    except TimeoutError:
        raise ServiceError("scan_timeout") from None
    if not image:
        raise ServiceError("invalid_input")
    return bytes(image)


def _only_file(form: bytes, line: bytes) -> tuple[bytes, str]:
    """Exactly one part: its headers, an empty line, the file, and the closing line."""
    start, closing = line + b"\r\n", b"\r\n" + line + b"--"
    part, found, after = form.rpartition(closing)
    if not found or after.strip(b"\r\n") or not part.startswith(start) or b"\r\n" + line in part:
        raise ServiceError("invalid_input")
    head, found, data = part.removeprefix(start).partition(b"\r\n\r\n")
    headers = BytesHeaderParser().parsebytes(head)
    disposition = "Content-Disposition"
    is_audio = headers.get_param("name", header=disposition) == "audio" and headers.get_filename() is not None
    if not found or headers.get_content_disposition() != "form-data" or not is_audio:
        raise ServiceError("invalid_input")
    return data, headers.get("Content-Type", "")
