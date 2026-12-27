"""Runs the real app on port 8000 with a made-up answer checker, to try it without Sarvam.

From the repository root: python -m backend.tests.http.sample_server
Then, in the frontend folder: npm run dev:practice

The database is temporary and disappears when the server stops.
"""
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn
from fastapi import FastAPI

from backend.app.database.sample_book import add_sample_book
from backend.app.database.sqlite import migrate
from backend.app.documents.split import split_pages
from backend.app.intelligence.assessment import assess
from backend.app.main import clean_up_regularly, create_app
from backend.app.schemas.assessment import Assessment, ModelReply, SeedAnswer
from backend.app.services.bundle import Services

# This only looks for words. It doesn't understand an answer.
_WORDS = {
    "storage": ("age", "ageing", "aging", "longer", "zyada"),
    "germination": ("sprout", "grow", "alive"),
}


async def look_for_words(answer: SeedAnswer, _seconds: float) -> Assessment:
    text = answer.answer.lower()
    ideas = [
        {"idea_id": idea, "status": "covered" if any(word in text for word in words) else "missing"}
        for idea, words in _WORDS.items()
    ]
    return assess(ModelReply(ideas=ideas))


def offline_app(path: Path) -> FastAPI:
    """Never calls Sarvam, whatever the settings say, so nothing counts towards the daily limits."""
    migrate(path)
    add_sample_book(path)
    services = Services(path, look_for_words, split_pages=split_pages, offline_demo=True)
    return create_app(services.open, ["http://localhost:5173"], clean_up_regularly(services))


if __name__ == "__main__":
    with TemporaryDirectory(prefix="smriti-") as folder:
        app = offline_app(Path(folder) / "sample.sqlite3")
        uvicorn.run(app, host="127.0.0.1", port=8000, server_header=False)
