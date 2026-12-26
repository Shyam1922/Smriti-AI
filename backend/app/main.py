"""Builds the web app around a set of services. Real services are not connected yet."""
import logging
import traceback
from collections.abc import Collection

from fastapi import FastAPI, Request, Response
from starlette.exceptions import HTTPException
from starlette.middleware import Middleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .api.errors import ServiceError, error_response
from .api.routes import router
from .api.services import OpenServices

log = logging.getLogger("smriti.api")


class SafeReplies:
    """Keeps replies out of caches, and turns a bug into a plain error without private details."""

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
                message["headers"] = [*message["headers"], (b"cache-control", b"no-store")]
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


def _http_error(_: Request, error: HTTPException) -> Response:
    codes = {404: "not_found", 405: "method_not_allowed"}
    return error_response(codes.get(error.status_code, "internal_error"), headers=error.headers)


def create_app(open_services: OpenServices, allowed_origins: Collection[str]) -> FastAPI:
    app = FastAPI(
        openapi_url=None,  # also removes the public documentation pages
        redirect_slashes=False,
        middleware=[Middleware(SafeReplies)],
        exception_handlers={ServiceError: _service_error, HTTPException: _http_error},
    )
    app.state.open_services = open_services
    app.state.allowed_origins = frozenset(allowed_origins)
    app.include_router(router)
    return app
