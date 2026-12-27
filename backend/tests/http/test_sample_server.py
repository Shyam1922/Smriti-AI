"""The practice server must never spend credits, even on a computer set up for live use."""
import sqlite3
import uuid
from contextlib import closing

import httpx
import pytest

from backend.app.services.recordings import wav
from backend.tests.http.conftest import TestClient
from backend.tests.http.sample_server import offline_app
from backend.tests.http.test_errors import assert_error

ORIGIN = "http://localhost:5173"


def test_live_settings_and_limits_do_not_reach_the_practice_server(portal, tmp_path, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "made-up-key")
    monkeypatch.setenv("SMRITI_LIVE_CHECKS", "1")
    monkeypatch.setenv("SMRITI_LIVE_SPEECH", "1")
    monkeypatch.setenv("SMRITI_LIVE_CHAPTERS", "1")
    monkeypatch.setenv("SMRITI_SESSION_DAILY_REQUESTS", "1")
    monkeypatch.setenv("SMRITI_APP_DAILY_REQUESTS", "1")
    monkeypatch.setattr(httpx, "AsyncHTTPTransport", lambda **_: pytest.fail("called Sarvam"))
    path = tmp_path / "sample.sqlite3"
    # The client keeps the Secure cookie only on https, unlike a browser on localhost.
    browser = TestClient(offline_app(path), base_url="https://localhost", headers={"Origin": ORIGIN})
    browser.portal = portal

    def send(method, path, body=None, **more):
        activity = body.get("client_request_id") if body else None
        headers = {"X-Activity-ID": activity or uuid.uuid4().hex}
        return browser.request(method, f"/api/v1{path}", json=body, headers=headers, **more)

    assert send("POST", "/sessions", {}).status_code == 201
    assert send("PUT", "/sessions/current/consent", {"text_assessment": True, "speech": True}).status_code == 200
    question = send("POST", "/challenges", {"book_id": "seed", "page": 2, "review_of": None}).json()
    for _ in range(3):
        answer = {
            "challenge_id": question["challenge_id"], "client_request_id": uuid.uuid4().hex,
            "answer": "Cold slows ageing.", "source_viewed": False, "feedback_language": "en",
        }
        feedback = send("POST", "/attempts", answer)
        assert (feedback.status_code, feedback.json()["result"]) == (200, "partial")

    text = "Warm air rises over the land. Moist air flows in from the sea."
    chapter = {"client_request_id": uuid.uuid4().hex, "title": "Monsoon winds", "text": text}
    book = send("POST", "/books", chapter).json()
    assert send("PUT", "/sessions/current/chapter-consent", {"chapter_processing": True}).status_code == 200
    written = send("POST", "/challenges", {"book_id": book["book_id"], "page": 1, "review_of": None})
    assert written.status_code == 201
    other = send("POST", f"/challenges/{written.json()['challenge_id']}/replace", {})
    assert (other.status_code, other.json()["question"] != written.json()["question"]) == (201, True)
    own = {**answer, "challenge_id": other.json()["challenge_id"], "client_request_id": uuid.uuid4().hex}
    checked = send("POST", "/attempts", {**own, "answer": "Warm air rises over the land."})
    assert (checked.status_code, len(checked.json()["ideas"])) == (200, 2)

    sound = {"audio": ("answer.wav", wav(bytes([0, 1, 0, 2]) * 8000), "audio/wav")}
    assert_error(send("POST", "/speech/transcribe", files=sound), "unavailable")
    assert_error(send("POST", "/speech/synthesize", {"attempt_id": feedback.json()["attempt_id"]}), "unavailable")
    with closing(sqlite3.connect(path)) as db:
        assert db.execute("SELECT count(*) FROM app_usage").fetchone() == (0,)
