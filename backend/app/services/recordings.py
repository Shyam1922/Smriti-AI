"""Convert supported recordings to metadata-free, bounded PCM in memory."""
import io
import os
import shutil
import struct
import subprocess
import wave
from array import array
from sys import byteorder

from ..core.errors import ServiceError

RATE = 16_000
SECOND = RATE * 2
MAX_SECONDS = 60


def pcm(data: bytes) -> bytes:
    """Check the container, actual PCM profile and complete frame count."""
    try:
        if len(data) < 44 or struct.unpack_from("<I", data, 4)[0] != len(data) - 8:
            raise ValueError
        # wave rounds bit depths up to bytes and reads just the first data chunk.
        # Reject fractional samples, duplicate sound tracks and inconsistent headers.
        position = 12
        fmt = size = None
        while position < len(data):
            kind, length = struct.unpack_from("<4sI", data, position)
            position += 8
            if kind == b"fmt ":
                if fmt is not None or length < 16:
                    raise ValueError
                fmt = struct.unpack_from("<HHIIHH", data, position)
            elif kind == b"data":
                if size is not None or length % 2:
                    raise ValueError
                size = length
            position += length + length % 2
        if position != len(data) or fmt != (1, 1, RATE, SECOND, 2, 16) or size is None:
            raise ValueError
        with wave.open(io.BytesIO(data), "rb") as reader:
            if (reader.getnchannels(), reader.getsampwidth(), reader.getframerate()) != (1, 2, RATE):
                raise ValueError
            count = reader.getnframes()
            if count > MAX_SECONDS * RATE:
                raise ServiceError("audio_too_large")
            frames = reader.readframes(count + 1)
            if len(frames) != 2 * count:
                raise ValueError
            return frames
    except (EOFError, ValueError, wave.Error, struct.error, RuntimeError):
        raise ServiceError("unsupported_media") from None


def wav(frames: bytes) -> bytes:
    output = io.BytesIO()
    with wave.open(output, "wb") as writer:
        writer.setparams((1, 2, RATE, 0, "NONE", ""))
        writer.writeframes(frames)
    return output.getvalue()


def _opus(data: bytes) -> bytes:
    # Optional compatibility path. The browser records WAV and needs no binary.
    binary = shutil.which("ffmpeg")
    if (not binary or not data.startswith(b"\x1aE\xdf\xa3") or b"webm" not in data[:128]
            or b"A_OPUS" not in data[:65536]):
        raise ServiceError("unsupported_media")
    try:
        result = subprocess.run(
            [binary, "-nostdin", "-loglevel", "error", "-xerror", "-protocol_whitelist", "pipe",
             "-f", "webm", "-c:a", "opus", "-threads", "1", "-i", "pipe:0",
             "-map", "0:a:0", "-t", "60.1", "-ac", "1", "-ar", str(RATE), "-f", "s16le", "pipe:1"],
            input=data, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=4, check=True,
            env={k: os.environ[k] for k in ("SystemRoot", "PATH") if k in os.environ},
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired:
        raise ServiceError("speech_timeout") from None
    except (OSError, subprocess.CalledProcessError):
        raise ServiceError("unsupported_media") from None
    return result.stdout


def audible(frames: bytes) -> bool:
    samples = array("h", frames)
    if byteorder != "little":
        samples.byteswap()
    return bool(samples) and max(samples) - min(samples) >= 64


def recording(data: bytes, media_type: str) -> bytes:
    if len(data) > 5 * 1024 * 1024:
        raise ServiceError("audio_too_large")
    media = media_type.lower().replace(" ", "")
    if media == "audio/wav":
        frames = pcm(data)
    elif media == "audio/webm;codecs=opus":
        frames = _opus(data)
    else:
        raise ServiceError("unsupported_media")
    if len(frames) > MAX_SECONDS * SECOND:
        raise ServiceError("audio_too_large")
    if not audible(frames):
        raise ServiceError("silence")
    return frames
