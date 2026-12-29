"""Consent and ownership are checked from SQLite before dispatch and after return."""
import asyncio
import base64
import hashlib
import secrets
import time
from collections.abc import Awaitable, Callable
from contextlib import suppress
from dataclasses import dataclass, field
from typing import Protocol

from ..core.errors import ServiceError
from ..integrations.sarvam.speech import SarvamSpeech
from ..schemas.assessment import FEEDBACK_LANGUAGES
from ..schemas.records import Feedback, SpokenQuestion, Transcript
from ..database.sample_book import BOOK_ID
from .chapter_state import bind, finish, owned, permissions, require_chapter, require_live
from .recordings import SECOND, audible, pcm, recording, wav
from .store import Context, Store, Visit
from .usage import reserve


class AudioInput(Protocol):
    data: bytes
    media_type: str


@dataclass(frozen=True)
class AudioOutput:
    data: bytes = field(repr=False)
    media_type: str = "audio/wav"


class Voice(Protocol):
    async def transcribe(self, audio: bytes, seconds: float) -> Transcript: ...
    async def translate_question(self, text: str, target: str, seconds: float) -> str: ...
    async def synthesize(self, text: str, language: str, seconds: float) -> bytes: ...


def _permission(visit: Visit) -> None:
    if not visit.may_speak:
        raise ServiceError("consent_required")


@dataclass(frozen=True)
class _Action:
    name: str
    fingerprint: bytes
    token: str = field(default_factory=lambda: secrets.token_urlsafe(16))

    @classmethod
    def make(cls, ctx: Context, kind: str, payload: bytes) -> "_Action":
        # Absent headers stay valid. Collapse identical anonymous deliveries
        # for one minute only. Named actions remain bound for the session.
        digest = hashlib.sha256(ctx.session_id.encode() + b"\0" + payload).digest()
        return cls(kind + ":" + (ctx.activity_id or "#" + digest.hex()), digest)

    def claim(self, visit: Visit) -> str | None:
        visit.check_id()
        key = (visit.session_id, self.name)
        row = visit.db.execute(
            "SELECT fingerprint, token, pending_until, finished_at FROM voice_requests"
            " WHERE session_id=? AND action=?", key,
        ).fetchone()
        if row:
            if row["fingerprint"] != self.fingerprint:
                raise ServiceError("request_conflict")
            if row["finished_at"] is not None:
                if visit.now - row["finished_at"] < 60_000_000:
                    return row["token"]
                if visit.activity_id:
                    raise ServiceError("request_conflict")
            elif row["pending_until"] > visit.now:
                raise ServiceError("in_progress", 2)
        visit.db.execute(
            "INSERT INTO voice_requests (session_id, action, fingerprint, token, pending_until)"
            " VALUES (?, ?, ?, ?, ?) ON CONFLICT(session_id, action) DO UPDATE SET"
            " token=excluded.token, pending_until=excluded.pending_until, finished_at=NULL",
            (*key, self.fingerprint, self.token, visit.now + 30_000_000),
        )
        return None

    def finish(self, visit: Visit) -> None:
        _permission(visit)
        changed = visit.db.execute(
            "UPDATE voice_requests SET pending_until=NULL, finished_at=?"
            " WHERE session_id=? AND action=? AND token=? AND pending_until>?",
            (visit.now, visit.session_id, self.name, self.token, visit.now),
        ).rowcount
        if not changed:
            raise ServiceError("speech_timeout")
        visit.renew()


def _remaining(deadline: float) -> float:
    seconds = deadline - time.monotonic()
    if seconds <= 0:
        raise ServiceError("speech_timeout")
    return seconds


class SpeechService:
    def __init__(self, store: Store, voice: Voice | None):
        self._store = store
        self._voice = voice

    async def _deliver[T: (Transcript, AudioOutput, SpokenQuestion)](
        self, ctx: Context, action: _Action, count: int, deadline: float,
        send: Callable[[Voice], Awaitable[T]], expected: type[T], playback=None,
        *, listen: tuple[str, str] | None = None,
    ) -> T:
        def authorize(visit: Visit) -> Voice | str:
            _permission(visit)
            book_id = playback(visit) if playback else None
            if self._voice is None:
                raise ServiceError("unavailable")
            previous = bind(visit, "listen", *listen, book_id=book_id) if listen else None
            replay = action.claim(visit)
            if replay is not None:
                return replay
            if previous and previous["result"]:
                # Revocation can remove a private voice receipt. Never bill a successful ID again.
                raise ServiceError("request_conflict")
            if book_id:
                visit.db.execute("UPDATE voice_requests SET book_id=? WHERE session_id=? AND token=?",
                                 (book_id, visit.session_id, action.token))
            _remaining(deadline)
            voice = self._voice.configured() if isinstance(self._voice, SarvamSpeech) else self._voice
            reserve(visit, count)
            return voice

        # Claim and quota commit together. Only the winning caller may dispatch.
        provider = await self._store.visit(ctx, authorize)
        if isinstance(provider, str):
            cached = self._store.voice_reply(ctx.session_id, provider)
            if not isinstance(cached, expected):
                # A restart or eviction must never silently charge for the same action.
                raise ServiceError("request_conflict")
            return cached
        try:
            result = await send(provider)
        except Exception:
            # Allow an explicit retry after a provider failure. Keep reserved
            # usage because a timeout may have been billed. Never auto-retry.
            with suppress(ServiceError):
                await self._store.run(lambda db, _: db.execute(
                    "DELETE FROM voice_requests WHERE session_id=? AND action=? AND token=?"
                    " AND pending_until IS NOT NULL", (ctx.session_id, action.name, action.token)
                ).rowcount, write=True)
            raise
        self._store.remember_voice(ctx.session_id, action.token, result)
        try:
            def deliver(v):
                if playback:
                    playback(v)
                if listen:
                    finish(v, action.token)
                action.finish(v)
            await self._store.visit(ctx, deliver)
        except BaseException:
            self._store.forget_voice(ctx.session_id, action.token)
            raise
        return result

    async def transcribe(self, ctx: Context, audio: AudioInput) -> Transcript:
        deadline = min(ctx.deadline, time.monotonic() + 15)
        await self._store.visit(ctx, _permission, write=False)
        if self._voice is None:
            raise ServiceError("unavailable")
        frames = await asyncio.to_thread(recording, audio.data, audio.media_type)
        # Saaras REST accepts at most 30 s. Split longer v0.3 recordings near the midpoint.
        parts = 1 if len(frames) <= 30 * SECOND else 2
        width = ((len(frames) // 2 + parts - 1) // parts) * 2
        segments = [frames[start:start + width] for start in range(0, len(frames), width)]
        chunks = [chunk for chunk in segments if audible(chunk)]
        if not chunks:
            raise ServiceError("silence")

        async def send(voice: Voice) -> Transcript:
            results = []
            for index, chunk in enumerate(chunks):
                if index:
                    await self._store.visit(ctx, _permission, write=False)
                results.append(await voice.transcribe(wav(chunk), _remaining(deadline)))
            text = " ".join(item.text for item in results)
            if len(text) > 2000:
                raise ServiceError("invalid_input")
            languages = {item.language for item in results}
            return Transcript(text=text, language=results[0].language if len(languages) == 1 else "mul")

        return await self._deliver(ctx, _Action.make(ctx, "record", frames), len(chunks), deadline, send, Transcript)

    async def read_question(self, ctx: Context, challenge_id: str, language: str) -> SpokenQuestion:
        if language not in FEEDBACK_LANGUAGES or not ctx.activity_id:
            raise ServiceError("invalid_input")
        deadline = min(ctx.deadline, time.monotonic() + 15)

        def playback(v: Visit):
            row = v.db.execute(
                "SELECT question, language, book_id FROM challenges JOIN questions USING(question_id)"
                " WHERE session_id=? AND challenge_id=?", (v.session_id, challenge_id),
            ).fetchone()
            if row is None:
                raise ServiceError("not_found")
            owned(v, row["book_id"])
            if self._voice is None:
                raise ServiceError("unavailable")
            _permission(v)
            if row["book_id"] == BOOK_ID:
                return row["question"], row["language"], None, permissions(v)[3]
            revision = require_chapter(v, "speech")
            require_live(voice=True)
            return row["question"], row["language"], row["book_id"], revision

        original = await self._store.visit(ctx, playback, write=False)
        question, source, book_id, _ = original

        def guard(v: Visit):
            if playback(v) != original:
                raise ServiceError("consent_required")
            _remaining(deadline)
            return book_id

        async def send(voice: Voice) -> SpokenQuestion:
            text = question
            if source != language:
                text = await voice.translate_question(question, language, min(6.0, _remaining(deadline)))
                await self._store.visit(ctx, guard, write=False)
            audio = await _speak(voice, text, language, deadline)
            return SpokenQuestion(challenge_id=challenge_id, language=language, question=text,
                                  audio=base64.b64encode(audio).decode("ascii"))

        action = _Action.make(ctx, "listen", challenge_id.encode() + b"\0" + language.encode())
        return await self._deliver(ctx, action, 1 if source == language else 2, deadline, send,
                                   SpokenQuestion, guard, listen=(challenge_id, language))

    async def synthesize(self, ctx: Context, attempt_id: str) -> AudioOutput:
        deadline = min(ctx.deadline, time.monotonic() + 15)

        def playback(visit: Visit):
            row = visit.db.execute(
                "SELECT feedback_json,book_id FROM attempts JOIN questions USING(question_id)"
                " WHERE session_id=? AND attempt_id=?",
                (visit.session_id, attempt_id),
            ).fetchone()
            if row is None:
                raise ServiceError("not_found")
            _permission(visit)
            owned(visit, row["book_id"])
            if row["book_id"] == BOOK_ID:
                return row[0], None, None
            revision = require_chapter(visit, "speech")
            require_live(voice=True)
            return row[0], row["book_id"], revision

        original = await self._store.visit(ctx, playback, write=False)
        feedback = Feedback.model_validate_json(original[0])

        def guard(v):
            if playback(v) != original:
                raise ServiceError("consent_required")
            return original[1]

        messages = [idea.message for idea in feedback.ideas]
        if feedback.hint:
            messages.append(feedback.hint)

        async def send(voice: Voice) -> AudioOutput:
            return AudioOutput(await _speak(voice, " ".join(messages), feedback.language, deadline))

        return await self._deliver(ctx, _Action.make(ctx, "play", attempt_id.encode()), 1, deadline, send, AudioOutput, guard)


async def _speak(voice: Voice, text: str, language: str, deadline: float) -> bytes:
    audio = await voice.synthesize(text, language, _remaining(deadline))
    try:
        frames = pcm(audio)
    except ServiceError:
        raise ServiceError("unavailable") from None
    if not audible(frames):
        raise ServiceError("unavailable")
    return wav(frames)
