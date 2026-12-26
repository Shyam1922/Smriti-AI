"""Each route gives the approved example, passes on what it was given and keeps the cookie right."""
from datetime import datetime

import pytest

from backend.tests.http.sample_services import example


def assert_approved(response, name):
    case = example(name)
    assert response.status_code == case["status"]
    assert response.json() == case["response"]
    assert response.headers["Content-Type"] == "application/json"


@pytest.mark.parametrize("ending", ["successful-retry", "assisted-retry"])
def test_a_first_visit_repeats_the_approved_examples(site, ending):
    names = ["session-created", "opening-new", "sample-page-one", "sample-page", "challenge", "consent-granted"]
    for name in [*names, "partial-answer", "opening-active-challenge", ending]:
        assert_approved(site.play(name), name)


def test_a_review_comes_due_and_starts_a_new_question(site):
    site.start_question()
    site.play("partial-answer")
    site.play("assisted-retry")
    bookmark = site.send("PUT", "/bookmarks/seed", {"page": 2}, "act-save")
    assert (bookmark.status_code, bookmark.json()) == (200, {"book_id": "seed", "page": 2})

    assert_approved(site.play("opening-returning"), "opening-returning")
    due = site.send("GET", "/reviews/due")
    opening = example("opening-returning")["response"]
    assert due.json() == {key: opening[key] for key in ("due_reviews", "next_review_at")}
    assert_approved(site.play("review-challenge"), "review-challenge")
    assert site.services.calls[-1] == ("create_challenge", "seed", 2, "q1")
    # Asking again brings back the same question.
    again = site.play("review-challenge")
    assert (again.status_code, again.json()["challenge_id"]) == (200, "q2")


def test_an_open_question_comes_back_with_its_help(site):
    site.start_question()
    marked = site.send("PUT", "/challenges/q1/source-view", {"source_viewed": True}, "act-look")
    assert (marked.status_code, marked.json()) == (200, {"source_viewed": True})
    assert_approved(site.play("challenge-resumed"), "challenge-resumed")


def test_permission_can_be_withdrawn(site):
    site.start()
    assert_approved(site.play("consent-granted"), "consent-granted")
    assert_approved(site.play("consent-withdrawn"), "consent-withdrawn")
    assert site.services.calls[-1] == ("set_consent", False, False)


def test_every_part_of_an_answer_reaches_the_service(site):
    site.start_question()
    site.play("partial-answer", answer="  Thandi जगह 🌱\n", source_viewed=True)
    assert site.services.calls[-1] == ("submit_attempt", "r1", "q1", "  Thandi जगह 🌱\n", True, "en")


def test_the_same_answer_sent_twice_is_checked_once(site):
    site.start_question()
    first = site.play("partial-answer")
    site.wait(minutes=1)
    again = site.send("POST", "/attempts", example("partial-answer")["request"], "r1")
    assert (again.status_code, again.json()) == (200, first.json())
    assert "Set-Cookie" not in again.headers


def test_services_are_closed_before_each_reply(site):
    app, open_at_reply = site.app, []

    async def watched(scope, receive, send):
        async def note(message):
            if message["type"] == "http.response.start":
                open_at_reply.append(site.services.open)
            await send(message)

        await app(scope, receive, note)

    site.app = watched
    site.browser = site.new_browser()
    site.start()
    assert site.play("sample-page").status_code == 200
    assert site.send("GET", "/books/seed/pages/3").status_code == 404
    assert site.send("DELETE", "/sessions/current").status_code == 204
    assert open_at_reply == [0, 0, 0, 0]


class TestCookie:
    def test_it_is_private_and_lasts_as_long_as_the_session(self, site):
        response = site.play("session-created")
        name, *parts = [part.strip() for part in response.headers["Set-Cookie"].split(";")]
        assert name == "smriti_session=token-1"
        assert {part.lower() for part in parts} == {
            "secure", "httponly", "samesite=lax", "path=/", "expires=fri, 08 jan 2027 04:27:00 gmt",
        }
        assert "token" not in response.text

    def test_a_returning_student_keeps_the_same_session(self, site):
        site.start()
        site.wait(days=1)
        again = site.send("POST", "/sessions", {})
        assert again.status_code == 200
        assert again.json()["expires_at"] == example("session-created")["response"]["expires_at"]
        assert site.services.calls[-1] == ("start", "token-1")

    def test_it_is_extended_only_when_the_session_is(self, site):
        site.start()
        site.wait(days=1)
        opened = site.send("GET", "/reader/open", activity_id="act-open")
        automatic = site.send("GET", "/books/seed/pages/1")
        assert "Set-Cookie" not in opened.headers and "Set-Cookie" not in automatic.headers

        chosen = site.send("GET", "/books/seed/pages/2", activity_id="act-turn")
        assert "smriti_session=token-1" in chosen.headers["Set-Cookie"]
        assert "expires=Sat, 09 Jan 2027 04:27:00 GMT" in chosen.headers["Set-Cookie"]
        repeated = site.send("GET", "/books/seed/pages/2", activity_id="act-turn")
        assert "Set-Cookie" not in repeated.headers

    def test_deleting_removes_the_data_and_the_cookie(self, site):
        site.start()
        response = site.send("DELETE", "/sessions/current")
        assert (response.status_code, response.content) == (204, b"")
        assert not site.browser.cookies and not site.services.students
        attributes = response.headers["Set-Cookie"].lower()
        assert all(part in attributes for part in ["max-age=0", "secure", "httponly", "samesite=lax", "path=/"])
        assert site.send("DELETE", "/sessions/current").status_code == 204

    def test_students_cannot_see_each_other(self, site):
        site.start_question()
        other = site.new_browser()
        assert other.post("/api/v1/sessions", json={}).status_code == 201
        looked = other.put("/api/v1/challenges/q1/source-view", json={"source_viewed": True})
        assert (looked.status_code, looked.json()["error"]["code"]) == (404, "not_found")
        review = example("foreign-review")
        reply = other.post(review["path"], json=review["request"])
        assert (reply.status_code, reply.json()) == (review["status"], review["response"])


def test_times_keep_their_time_zone(site):
    site.start_question()
    feedback = site.play("partial-answer").json()
    assert datetime.fromisoformat(feedback["next_review_at"]).tzinfo
