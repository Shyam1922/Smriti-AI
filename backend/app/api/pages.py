"""Shows the built frontend from the same address as the API, so the site needs only one server."""
from pathlib import Path

from fastapi import FastAPI
from starlette.requests import Request
from starlette.responses import FileResponse
from starlette.staticfiles import StaticFiles

_PAGE_HEADERS = {
    # Only our own files may run or load. The one exception is feedback read aloud, which the page holds itself.
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' data:; media-src blob:; object-src 'none'; "
        "base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    ),
    "Permissions-Policy": "microphone=(self), camera=(), geolocation=()",
    "Referrer-Policy": "no-referrer",
}


def cache_rule(path: str, status: int) -> bytes:
    """A built file has its contents in its name, so it never changes. Everything else is asked for again."""
    if path.startswith("/assets/") and status in (200, 206, 304):
        return b"public, max-age=31536000, immutable"
    return b"no-store"


def add_pages(app: FastAPI, folder: Path) -> None:
    """Adds only the home page and its files, so the API keeps its own replies for wrong addresses."""
    index = folder / "index.html"
    if not index.is_file():
        raise RuntimeError(f"No built frontend in {folder}. Run npm run build in the frontend folder first.")

    async def home(_: Request) -> FileResponse:
        return FileResponse(index, headers=_PAGE_HEADERS)

    app.add_route("/", home, methods=["GET"])
    app.mount("/assets", StaticFiles(directory=folder / "assets"))
