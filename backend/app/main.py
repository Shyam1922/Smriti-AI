"""Builds the web app. Run the real one with: uvicorn --factory backend.app.main:start"""
import asyncio
import logging
import os
import traceback
from collections.abc import AsyncIterator, Callable, Collection
from contextlib import AbstractAsyncContextManager, asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI, Request, Response
from starlette.exceptions import HTTPException
from starlette.middleware import Middleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .api.errors import error_response
from .api.pages import add_pages, cache_rule
from .api.routes import router
from .api.services import OpenServices
from .core.errors import ServiceError
from .database.sample_book import add_sample_book
from .database.sqlite import migrate
from .documents.split import split_pages
from .services.assessment import ask_sarvam, checking_is_off
from .services.bundle import Services

log = logging.getLogger("smriti.api")

Lifespan = Callable[[FastAPI], AbstractAsyncContextManager[None]]
# Git ignores this file.
_DATABASE = Path(__file__).parents[1] / "data" / "smriti.sqlite3"
_CLEAN_UP_EVERY = 600  # seconds


class SafeReplies:
    """Keeps private replies out of caches, and turns a bug into a plain error without private details."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = False

        async def send_uncached(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
                rule = cache_rule(scope["path"], message["status"])
                extra = [(b"cache-control", rule), (b"x-content-type-options", b"nosniff")]
                message["headers"] = [*message["headers"], *extra]
            await send(message)

        try:
            await self.app(scope, receive, send_uncached)
        except Exception as error:
            # The error's own text may hold an answer, so log only its type and where it happened.
            where = "".join(traceback.format_list(traceback.extract_tb(error.__traceback__)))
            log.error("Unexpected %s\n%s", type(error).__name__, where)
            if not started:
                await error_response("internal_error")(scope, receive, send_uncached)


def _service_error(_: Request, error: ServiceError) -> Response:
    return error_response(error.code, error.retry_after)


def _http_error(request: Request, error: HTTPException) -> Response:
    if error.status_code == 405:
        # The error names the methods of only one route, but /books has two.
        here = [route for route in router.routes if route.path_regex.match(request.scope["path"])]
        methods = sorted(method for route in here for method in route.methods)
        return error_response("method_not_allowed", headers={"Allow": ", ".join(methods)} if here else error.headers)
    return error_response("not_found" if error.status_code == 404 else "internal_error", headers=error.headers)


def create_app(
    open_services: OpenServices,
    allowed_origins: Collection[str],
    lifespan: Lifespan | None = None,
    pages: Path | None = None,
) -> FastAPI:
    """`pages` is the folder of the built frontend, when this server should show it too."""
    app = FastAPI(
        lifespan=lifespan,
        openapi_url=None,  # also removes the public documentation pages
        redirect_slashes=False,
        middleware=[Middleware(SafeReplies)],
        exception_handlers={ServiceError: _service_error, HTTPException: _http_error},
    )
    app.state.open_services = open_services
    app.state.allowed_origins = frozenset(allowed_origins)
    app.include_router(router)
    if pages:
        add_pages(app, pages)
    return app


def clean_up_regularly(services: Services) -> Lifespan:
    """While the app runs, deletes the data of students whose sessions have ended."""

    async def clean_up() -> None:
        while True:
            try:
                await services.sessions.delete_expired()
            except Exception as error:
                log.error("Could not delete ended sessions: %s", type(error).__name__)
            await asyncio.sleep(_CLEAN_UP_EVERY)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        task = asyncio.create_task(clean_up())
        yield
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task

    return lifespan


def start() -> FastAPI:
    """The real app, with settings from the environment."""
    path = Path(os.environ.get("SMRITI_DATABASE", _DATABASE))
    path.parent.mkdir(parents=True, exist_ok=True)
    migrate(path)
    add_sample_book(path)
    # Each check costs Sarvam credits, so having a key is not enough to switch them on.
    check = ask_sarvam if os.environ.get("SMRITI_LIVE_CHECKS") == "1" else checking_is_off
    services = Services(path, check, split_pages=split_pages)
    origin = os.environ.get("SMRITI_ORIGIN", "http://localhost:5173")
    pages = os.environ.get("SMRITI_PAGES")
    return create_app(services.open, [origin], clean_up_regularly(services), Path(pages) if pages else None)
