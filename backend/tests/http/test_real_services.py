"""Replays the approved examples through the real routes, services and database.

Only the answer checker is made up. It gives the statuses in the example.
"""
import time
from datetime import datetime, timedelta

import httpx
import pytest

from backend.app import main
from backend.app.database.sample_book import add_sample_book
from backend.app.database.sqlite import migrate, transaction
from backend.app.intelligence.assessment import assess
from backend.app.main import create_app
from backend.app.schemas.assessment import ModelReply
from backend.app.services.bundle import Services
from backend.tests.http.conftest import ORIGIN, Site, TestClient
from backend.tests.http.sample_services import CHAPTER_STEPS, example

# The examples name the two ideas i1 and i2.
IDEAS = {"i1": "storage", "i2": "germination"}
# Steps that an example expects first but doesn't name.
FIRST = {
    "opening-new": "session-created",
    "sample-page": "session-created",
    "challenge": "consent-granted",
    "opening-returning": "assisted-retry",
}
# Their wording of the hint or message differs from the app's own fixed wording.
OWN_WORDS = {"contradicted-answer", "nothing-covered", "uncertain-answer", "uncertain-existing-review"}


class RealSite(Site):
    def __init__(self, portal, path):
        super().__init__(portal)
        migrate(path)
        add_sample_book(path)
        self.path = path
        self.statuses = []
        self.services = Services(path, self.check, lambda: self.now)
        self.app = create_app(self.services.open, [ORIGIN])
        self.browser = self.new_browser()
        self.ids = dict(IDEAS)  # an example's ID: the real one

    async def check(self, _answer, _seconds):
        pairs = zip(("storage", "germination"), self.statuses, strict=True)
        return assess(ModelReply(ideas=[{"idea_id": idea, "status": status} for idea, status in pairs]))

    def translate(self, value):
        """Puts the real IDs in an example, and turns its times into instants."""
        if isinstance(value, dict):
            return {key: self.translate(item) for key, item in value.items()}
        if isinstance(value, list):
            return [self.translate(item) for item in value]
        if isinstance(value, str) and value in self.ids:
            return self.ids[value]
        try:
            return datetime.fromisoformat(value) if "T" in value else value
        except (TypeError, ValueError):
            return value

    def step(self, case, name=""):
        path = "/".join(self.ids.get(part, part) for part in case["path"].removeprefix("/api/v1").split("/"))
        activity_id = case.get("request_headers", {}).get("X-Activity-ID")
        self.statuses = [idea["status"] for idea in case["response"].get("ideas", [])]
        response = self.send(case["method"], path, self.translate(case["request"]), activity_id)
        assert response.status_code == case["status"], (name, response.text)
        body = response.json()
        for key in ("challenge_id", "attempt_id"):
            if key in case["response"]:
                self.ids.setdefault(case["response"][key], body[key])
        actual, expected = self.translate(body), self.translate(case["response"])
        if "feedback_languages" in expected:
            # The examples are from v0.3. Later versions added Hindi and nine more languages.
            expected["feedback_languages"] = ["en", "hi", "bn", "gu", "kn", "ml", "mr", "or", "pa", "ta", "te"]
            # Reading scanned pages is off unless the server's settings turn it on.
            expected["scans"] = False
        if name in OWN_WORDS:
            for reply in (actual, expected):
                assert reply.pop("hint")
                assert all(idea.pop("message") for idea in reply["ideas"])
        assert actual == expected, name
        return response

    def replay(self, name):
        case = example(name)
        before = case.get("after") or FIRST.get(name)
        if before:
            self.replay(before)
        if name == "opening-returning":
            assert self.send("PUT", "/bookmarks/seed", {"page": 2}, "act-place").status_code == 200
        if "now" in case:
            self.now = datetime.fromisoformat(case["now"])
        for step in case.get("before", []):
            self.step(step)
        return self.step(case, name)

    def count(self, table):
        with transaction(self.path) as db:
            return db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]


@pytest.fixture
def real(portal, tmp_path):
    return RealSite(portal, tmp_path / "smriti.sqlite3")


@pytest.mark.parametrize("name", [
    "sample-page-one", "sample-page", "consent-withdrawn", "opening-active-challenge", "challenge-resumed",
    "successful-retry", "assisted-first-attempt", "contradicted-answer", "nothing-covered", "uncertain-answer",
    "uncertain-review-resumed",
])
def test_an_approved_example_and_everything_before_it(real, name):
    real.replay(name)


def test_an_unclear_review_ends_as_the_example_says(real):
    real.replay("uncertain-review-resumed")
    expected = example("uncertain-review-resumed")["expect"]
    due = real.send("GET", "/reviews/due").json()
    assert datetime.fromisoformat(due["next_review_at"]) == datetime.fromisoformat(expected["next_review_at"])
    assert len(due["due_reviews"]) == 1 and real.count("challenges") == 2 and real.count("reviews") == 1
    real.now = datetime.fromisoformat(expected["if_correct_at"])
    real.statuses = ["covered", "covered"]
    answer = {**example("partial-answer")["request"], "challenge_id": real.ids["q2"], "client_request_id": "last"}
    reply = real.send("POST", "/attempts", answer, "last").json()
    assert datetime.fromisoformat(reply["next_review_at"]) == datetime.fromisoformat(expected["then_next_review_at"])


def test_a_sentence_without_a_certain_place(real):
    real.replay("challenge")
    with transaction(real.path, write=True) as db:
        db.execute("UPDATE required_ideas SET excerpt = 'Changed' WHERE idea_id = 'germination'")
    real.now = datetime.fromisoformat(example("null-evidence")["now"])
    real.step(example("null-evidence"))


def test_another_student_cannot_use_this_review(real):
    real.replay("opening-returning")
    real.browser = real.new_browser()
    assert real.send("POST", "/sessions", {}).status_code == 201
    before = real.count("challenges")
    real.step(example("foreign-review"))
    assert real.count("challenges") == before


def refused(response, code):
    return (response.status_code, response.json()["error"]["code"]) == code


def test_the_approved_refusals(real):
    real.replay("partial-answer")
    answer = real.translate(example("partial-answer")["request"])

    def send(changes, activity_id="new"):
        return real.send("POST", "/attempts", {**answer, "client_request_id": activity_id, **changes}, activity_id)

    first = send({}, "r1")
    assert first.status_code == 200 and "Set-Cookie" not in first.headers
    assert first.json()["attempt_id"] == real.ids["a1"] and real.count("attempts") == 1
    assert refused(send({"answer": "Changed answer"}, "r1"), (409, "request_conflict"))
    assert refused(send({"feedback_language": "fr"}), (422, "invalid_input"))
    assert refused(send({"answer": "a" * 10_001}), (422, "invalid_input"))
    question = {"book_id": "seed", "page": 2, "review_of": real.ids["q1"]}
    assert refused(real.send("POST", "/challenges", question, "early"), (409, "review_not_due"))
    assert refused(real.send("POST", "/challenges", {**question, "page": 1}, "none"), (404, "not_found"))
    assert refused(real.send("PUT", "/bookmarks/seed", {"page": 10**400}, "far"), (404, "not_found"))
    real.send("PUT", "/sessions/current/consent", {"text_assessment": False, "speech": False}, "no")
    assert refused(send({}), (403, "consent_required"))


def test_an_answer_in_hindi_gets_hindi_feedback(real):
    real.replay("challenge")
    english = {**example("partial-answer")["request"], "challenge_id": real.ids["q1"], "client_request_id": "english"}
    hindi = {**english, "answer": "बीज ठंडे रहते हैं।", "client_request_id": "hindi", "feedback_language": "hi"}
    real.statuses = ["covered", "missing"]
    before = real.send("POST", "/attempts", english, "english").json()
    reply = real.send("POST", "/attempts", hindi, "hindi").json()
    assert reply["language"] == "hi" and reply["result"] == "partial"
    assert [idea["message"] for idea in reply["ideas"]] == ["आपने यह बात सही बताई।", "यह बात आपके जवाब में नहीं है।"]
    assert reply["hint"] == "कर्मचारियों को कैसे पता चलता है कि रखे हुए बीज अभी भी काम के हैं?"
    # The words from the book stay as they are in the book.
    assert [idea["evidence"] for idea in reply["ideas"]] == [idea["evidence"] for idea in before["ideas"]]
    assert before["language"] == "en" and real.send("POST", "/attempts", english, "english").json() == before
    assert real.send("POST", "/attempts", hindi, "hindi").json() == reply and real.count("attempts") == 2
    assert refused(real.send("POST", "/attempts", {**hindi, "feedback_language": "en"}, "hindi"), (409, "request_conflict"))


def test_a_finished_question_refuses_a_late_look(real):
    real.replay("successful-retry")
    path = f"/challenges/{real.ids['q1']}/source-view"
    assert refused(real.send("PUT", path, {"source_viewed": True}, "late"), (409, "challenge_closed"))
    assert real.send("GET", "/books/seed/pages/2").status_code == 200


def test_the_cookie_follows_the_session(real):
    real.replay("session-created")
    real.now += timedelta(days=1)
    assert "Set-Cookie" not in real.send("GET", "/reader/open", activity_id="open").headers
    turned = real.send("GET", "/books/seed/pages/2", activity_id="turn")
    assert "expires=Sat, 09 Jan 2027 04:27:00 GMT" in turned.headers["Set-Cookie"]
    assert real.send("DELETE", "/sessions/current").status_code == 204
    assert real.count("sessions") == 0
    assert refused(real.send("GET", "/reader/open"), (401, "session_expired"))


class TestStart:
    """The app as it really starts, on a temporary database."""

    @pytest.fixture
    def settings(self, monkeypatch, tmp_path):
        monkeypatch.setenv("SMRITI_DATABASE", str(tmp_path / "new folder" / "app.sqlite3"))
        monkeypatch.setenv("SMRITI_ORIGIN", ORIGIN)
        monkeypatch.setenv("SARVAM_API_KEY", "made-up-key")
        monkeypatch.delenv("SMRITI_LIVE_CHECKS", raising=False)
        monkeypatch.setattr(main, "ask_sarvam", lambda *_: pytest.fail("asked Sarvam"))
        return monkeypatch

    @staticmethod
    def answer_once(app):
        with TestClient(app, base_url=ORIGIN, headers={"Origin": ORIGIN, "X-Activity-ID": "r1"}) as browser:
            assert browser.post("/api/v1/sessions", json={}).status_code == 201
            browser.put("/api/v1/sessions/current/consent", json={"text_assessment": True, "speech": False})
            question = browser.post("/api/v1/challenges", json=example("challenge")["request"]).json()
            answer = {**example("partial-answer")["request"], "challenge_id": question["challenge_id"]}
            return browser.post("/api/v1/attempts", json=answer)

    def test_a_key_alone_never_switches_paid_checks_on(self, settings):
        assert refused(self.answer_once(main.start()), (503, "unavailable"))

    def test_paid_checks_need_their_own_switch(self, settings):
        asked = []

        async def ask(answer, seconds):
            asked.append(answer.answer)
            return assess(ModelReply(ideas=[{"idea_id": idea, "status": "covered"} for idea in IDEAS.values()]))

        settings.setattr(main, "ask_sarvam", ask)
        settings.setenv("SMRITI_LIVE_CHECKS", "1")
        assert self.answer_once(main.start()).json()["result"] == "complete"
        assert asked == [example("partial-answer")["request"]["answer"]]

    @pytest.mark.parametrize("checks", ["0", "1"])
    def test_a_chapter_is_saved_but_reaches_sarvam_only_with_its_own_switch(self, settings, checks):
        settings.setenv("SMRITI_LIVE_CHECKS", checks)
        settings.delenv("SMRITI_LIVE_CHAPTERS", raising=False)
        settings.setattr(httpx, "AsyncHTTPTransport", lambda **_: pytest.fail("called Sarvam"))
        with TestClient(main.start(), base_url=ORIGIN, headers={"Origin": ORIGIN}) as browser:

            def send(method, path, body, activity_id):
                return browser.request(method, f"/api/v1{path}", json=body, headers={"X-Activity-ID": activity_id})

            send("POST", "/sessions", {}, "start")
            chapter = {**CHAPTER_STEPS["created"]["request"], "client_request_id": "add1"}
            book = send("POST", "/books", chapter, "add1")
            assert (book.status_code, book.json()["total_pages"]) == (201, 1)
            send("PUT", "/sessions/current/chapter-consent", {"chapter_processing": True}, "permit")
            question = {"book_id": book.json()["book_id"], "page": 1, "review_of": None}
            assert refused(send("POST", "/challenges", question, "ask"), (503, "unavailable"))

    def test_starting_again_keeps_the_data(self, settings):
        with TestClient(main.start(), base_url=ORIGIN, headers={"Origin": ORIGIN}) as browser:
            browser.post("/api/v1/sessions", json={})
            cookies = browser.cookies
        with TestClient(main.start(), base_url=ORIGIN, headers={"Origin": ORIGIN}, cookies=cookies) as browser:
            assert browser.post("/api/v1/sessions", json={}).status_code == 200


def test_ended_sessions_are_deleted_while_the_app_runs(real, monkeypatch):
    monkeypatch.setattr(main, "_CLEAN_UP_EVERY", 0.01)
    real.replay("session-created")
    app = create_app(real.services.open, [ORIGIN], main.clean_up_regularly(real.services))
    with TestClient(app):
        time.sleep(0.1)
        assert real.count("sessions") == 1
        real.now += timedelta(days=14)
        for _ in range(100):
            if real.count("sessions") == 0:
                break
            time.sleep(0.02)
    assert real.count("sessions") == 0
