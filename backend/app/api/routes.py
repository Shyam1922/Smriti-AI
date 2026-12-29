"""The routes from contracts/api-contract.md, v0.3, and contracts/v0.4, v0.9 to v0.12. Every rule lives in a service."""
from fastapi import APIRouter, Depends, Request, Response

from ..core.errors import ServiceError
from .requests import (
    COOKIE,
    MAX_CHAPTER_BYTES,
    AttemptInput,
    BookmarkInput,
    ChallengeInput,
    ChapterConsentInput,
    ChapterInput,
    ConsentInput,
    IdentifiedCall,
    ListenInput,
    MissedInput,
    NoInput,
    SourceViewInput,
    StudentCall,
    SynthesisInput,
    check_activity_id,
    check_origin,
    page_number,
    read_json,
    send,
    set_cookie,
)
from .services import SpeechService
from .uploads import read_audio, read_image

router = APIRouter(prefix="/api/v1", dependencies=[Depends(check_origin), Depends(check_activity_id)])


@router.post("/sessions")
async def start_session(request: Request) -> Response:
    await read_json(request, NoInput)
    async with request.app.state.open_services() as services:
        grant = await services.sessions.start(request.cookies.get(COOKIE))
    response = send(grant.session, 201 if grant.created else 200)
    set_cookie(response, grant.token, grant.session.expires_at)
    return response


@router.delete("/sessions/current")
async def delete_session(request: Request) -> Response:
    async with request.app.state.open_services() as services:
        await services.sessions.delete_session(request.cookies.get(COOKIE))
    response = Response(status_code=204)
    response.delete_cookie(COOKIE, path="/", secure=True, httponly=True, samesite="lax")
    return response


@router.put("/sessions/current/consent")
async def set_consent(call: StudentCall) -> Response:
    body = await read_json(call.request, ConsentInput)
    return call.reply(await call.services.sessions.set_consent(call.ctx, body.text_assessment, body.speech))


@router.put("/sessions/current/chapter-consent")
async def set_chapter_consent(call: IdentifiedCall) -> Response:
    body = await read_json(call.request, ChapterConsentInput)
    return call.reply(await call.services.sessions.set_chapter_consent(call.ctx, body.chapter_processing))


@router.get("/books")
async def list_books(call: StudentCall) -> Response:
    return call.reply(await call.services.books.list_books(call.ctx))


@router.post("/books")
async def add_book(call: IdentifiedCall) -> Response:
    body = await read_json(call.request, ChapterInput, MAX_CHAPTER_BYTES, "body_too_large")
    if body.client_request_id != call.activity_id:
        raise ServiceError("invalid_input")
    grant = await call.services.books.add_book(call.ctx, **body.model_dump())
    return call.reply(grant.book, 201 if grant.created else 200)


@router.delete("/books/{book_id}")
async def delete_book(call: IdentifiedCall, book_id: str) -> Response:
    await call.services.books.delete_book(call.ctx, book_id)
    return call.reply_empty()


@router.post("/books/{book_id}/missed")
async def open_missed(call: IdentifiedCall, book_id: str) -> Response:
    """Shows book text, so the service notes that like any other look at the book."""
    body = await read_json(call.request, MissedInput)
    return call.reply(await call.services.books.open_missed(call.ctx, book_id, body.language))


@router.get("/reader/open")
async def open_reader(call: StudentCall) -> Response:
    return call.reply(await call.services.reading.open_reader(call.ctx))


@router.get("/books/{book_id}/pages/{page}")
async def read_page(call: StudentCall, book_id: str, page: str) -> Response:
    return call.reply(await call.services.reading.read_page(call.ctx, book_id, page_number(page)))


@router.put("/bookmarks/{book_id}")
async def save_bookmark(call: StudentCall, book_id: str) -> Response:
    body = await read_json(call.request, BookmarkInput)
    return call.reply(await call.services.reading.save_bookmark(call.ctx, book_id, body.page))


@router.post("/challenges")
async def create_challenge(call: StudentCall) -> Response:
    body = await read_json(call.request, ChallengeInput)
    grant = await call.services.challenges.create_challenge(call.ctx, body.book_id, body.page, body.review_of)
    return call.reply(grant.challenge, 201 if grant.created else 200)


@router.post("/challenges/{challenge_id}/replace")
async def replace_challenge(call: IdentifiedCall, challenge_id: str) -> Response:
    await read_json(call.request, NoInput)
    grant = await call.services.challenges.replace_challenge(call.ctx, challenge_id)
    return call.reply(grant.challenge, 201 if grant.created else 200)


@router.put("/challenges/{challenge_id}/source-view")
async def mark_source_viewed(call: StudentCall, challenge_id: str) -> Response:
    await read_json(call.request, SourceViewInput)
    return call.reply(await call.services.challenges.mark_source_viewed(call.ctx, challenge_id))


@router.post("/challenges/{challenge_id}/answer")
async def show_answer(call: IdentifiedCall, challenge_id: str) -> Response:
    """For a student who doesn't know the answer. The service notes it like a look at the page."""
    await read_json(call.request, NoInput)
    return call.reply(await call.services.challenges.reveal_answer(call.ctx, challenge_id))


@router.post("/attempts")
async def submit_attempt(call: StudentCall) -> Response:
    body = await read_json(call.request, AttemptInput)
    # Also checks the form of the request ID, because the activity ID was checked already.
    if body.client_request_id != call.activity_id:
        raise ServiceError("invalid_input")
    return call.reply(await call.services.assessment.submit_attempt(call.ctx, **body.model_dump()))


def _speech(call: StudentCall) -> SpeechService:
    speech = getattr(call.services, "speech", None)
    if speech is None:
        raise ServiceError("unavailable")
    return speech


@router.post("/speech/transcribe")
async def transcribe(call: StudentCall) -> Response:
    speech = _speech(call)
    return call.reply(await speech.transcribe(call.ctx, await read_audio(call.request)))


@router.post("/speech/synthesize")
async def synthesize(call: StudentCall) -> Response:
    body = await read_json(call.request, SynthesisInput)
    return call.reply_with_sound(await _speech(call).synthesize(call.ctx, body.attempt_id))


@router.post("/challenges/{challenge_id}/listen")
async def read_question(call: IdentifiedCall, challenge_id: str) -> Response:
    """The question in the language the student chose, as words and as sound."""
    body = await read_json(call.request, ListenInput)
    return call.reply(await _speech(call).read_question(call.ctx, challenge_id, body.language))


@router.post("/scans/pages")
async def read_scan(call: IdentifiedCall) -> Response:
    """One picture of a page. Its text goes back to the student, and nothing is kept."""
    scans = getattr(call.services, "scans", None)
    if scans is None:
        raise ServiceError("unavailable")
    names = [name for name, _ in call.request.query_params.multi_items()]
    if names != ["language"]:
        raise ServiceError("invalid_input")
    image = await read_image(call.request, call.ctx.deadline)
    return call.reply(await scans.read_page(call.ctx, call.request.query_params["language"], image))


@router.get("/reviews/due")
async def due_reviews(call: StudentCall) -> Response:
    return call.reply(await call.services.reviews.due_reviews(call.ctx))
