"""Every refusal has the approved status and wording, and nothing private ever leaks."""
import json
import logging
import re
from pathlib import Path

import pytest

from backend.app.api.errors import ERRORS
from backend.app.core.errors import ServiceError
from backend.tests.http.sample_services import CHAPTER_STEPS, example

CONTRACT = Path(__file__).parents[3] / "contracts" / "v0.4" / "api-contract.md"
CASES = example("errors")["cases"] + [
    {
        "status": int(status),
        "response": {"error": {"code": code, "retryable": again == "true", "message": message, "language": "en"}},
    }
    for status, code, again, message in re.findall(
        r"^\| (\d{3}) \| (\w+) \| (true|false) \| (.+) \|$", CONTRACT.read_text(encoding="utf-8"), re.M
    )
] + [
    # From contract v0.10.
    {"status": status, "response": {"error": {"code": code, "retryable": again, "message": message, "language": "en"}}}
    for status, code, again, message in [
        (413, "image_too_large", False, "Send a smaller picture."),
        (504, "scan_timeout", True, "Reading the page took too long."),
    ]
]
SECRET = "my private answer"

# Method, path and a JSON body that works. Together these are all 21 routes.
# A recording and a picture are not JSON, so test_speech.py and test_scans.py have their own tests.
ROUTES = [
    ("POST", "/sessions", {}),
    ("DELETE", "/sessions/current", None),
    ("PUT", "/sessions/current/consent", {"text_assessment": True, "speech": False}),
    ("PUT", "/sessions/current/chapter-consent", {"chapter_processing": True}),
    ("GET", "/reader/open", None),
    ("GET", "/books", None),
    ("POST", "/books", {**CHAPTER_STEPS["created"]["request"], "client_request_id": "r1"}),
    ("DELETE", "/books/b1", None),
    ("POST", "/books/seed/missed", {"language": "ta"}),
    ("GET", "/books/seed/pages/1", None),
    ("PUT", "/bookmarks/seed", {"page": 2}),
    ("POST", "/challenges", {"book_id": "seed", "page": 2, "review_of": None}),
    ("PUT", "/challenges/q1/source-view", {"source_viewed": True}),
    ("POST", "/challenges/q1/replace", {}),
    ("POST", "/challenges/q1/answer", {}),
    ("POST", "/challenges/q1/listen", {"language": "hi"}),
    ("POST", "/attempts", example("partial-answer")["request"]),
    ("POST", "/speech/transcribe", None),
    ("POST", "/speech/synthesize", {"attempt_id": "a1"}),
    ("POST", "/scans/pages", None),
    ("GET", "/reviews/due", None),
]
WRITES = [route for route in ROUTES if route[0] != "GET"]
WITH_BODY = [route for route in ROUTES if route[2] is not None]
FOR_STUDENTS = [route for route in ROUTES if route[1] not in ("/sessions", "/sessions/current")]


def allowed(path):
    return ", ".join(sorted(route[0] for route in ROUTES if route[1] == path))


def assert_error(response, code):
    case = next(case for case in CASES if case["response"]["error"]["code"] == code)
    assert (response.status_code, response.json()) == (case["status"], case["response"])
    for name, value in case.get("headers", {}).items():
        assert name in response.headers and (name == "Allow" or response.headers[name] == value)
    assert response.headers["Cache-Control"] == "no-store"


def test_the_error_table_is_exactly_the_approved_one():
    approved = {c["response"]["error"]["code"]: (c["status"], c["response"]["error"]["retryable"]) for c in CASES}
    assert {code: (status, retryable) for code, (status, retryable, _) in ERRORS.items()} == approved


# A wrong method is noticed before any service, so it has its own test below.
@pytest.mark.parametrize("code", sorted(ERRORS.keys() - {"method_not_allowed"}))
def test_a_service_error_becomes_the_approved_reply(site, code):
    site.start()
    site.services.fail["open_reader"] = ServiceError(code)
    assert_error(site.send("GET", "/reader/open"), code)


def test_the_wait_comes_from_the_service_when_it_knows(site):
    site.start()
    site.services.fail["open_reader"] = ServiceError("rate_limited", retry_after=7)
    assert site.send("GET", "/reader/open").headers["Retry-After"] == "7"


@pytest.mark.parametrize("failure", [ValueError(SECRET), ServiceError(SECRET), KeyError(SECRET)])
def test_a_bug_never_shows_or_logs_private_text(site, caplog, failure):
    site.start_question()
    site.services.fail["submit_attempt"] = failure
    with caplog.at_level(logging.DEBUG):
        response = site.play("partial-answer", answer=SECRET)
    assert_error(response, "internal_error")
    assert "Unexpected" in caplog.text and "Traceback" not in caplog.text
    assert SECRET not in caplog.text and "token-1" not in caplog.text


@pytest.mark.parametrize(("method", "path", "body"), FOR_STUDENTS)
def test_every_private_route_needs_a_session(site, method, path, body):
    assert_error(site.send(method, path, body, "r1"), "session_expired")


def test_an_ended_session_cannot_be_used(site):
    site.start()
    site.wait(days=14)
    assert_error(site.send("GET", "/reader/open"), "session_expired")


@pytest.mark.parametrize("origin", [None, "null", "https://evil.test", "https://smriti.test.evil.test", "http://smriti.test"])
@pytest.mark.parametrize(("method", "path", "body"), WRITES)
def test_other_websites_cannot_change_anything(site, method, path, body, origin):
    site.start_question()
    before = len(site.services.calls)
    site.browser.headers.pop("Origin")
    headers = {"X-Activity-ID": "r1", **({"Origin": origin} if origin else {})}
    response = site.browser.request(method, f"/api/v1{path}", json=body, headers=headers)
    assert_error(response, "forbidden_origin")
    assert len(site.services.calls) == before


@pytest.mark.parametrize(("method", "path", "body"), ROUTES)
def test_a_wrong_method_names_the_right_ones(site, method, path, body):
    for other in {"GET", "POST", "PUT", "DELETE", "PATCH", "HEAD"} - set(allowed(path).split(", ")):
        response = site.send(other, path)
        assert (response.status_code, response.headers["Allow"]) == (405, allowed(path))
        if other != "HEAD":
            assert_error(response, "method_not_allowed")


@pytest.mark.parametrize(
    "path", ["/unknown", "/sessions/", "/books/", "/books/b1/pages", "/reader/open/", "/speech/unknown", "/../../docs", "/../../openapi.json"]
)
def test_anything_else_does_not_exist(site, path):
    site.start()
    assert_error(site.send("GET", path), "not_found")


class TestBody:
    @pytest.mark.parametrize(("method", "path", "body"), WITH_BODY)
    def test_it_must_be_json(self, site, method, path, body):
        site.start_question()

        def reply(content, media_type="application/json"):
            headers = {"X-Activity-ID": "r1", **({"Content-Type": media_type} if media_type else {})}
            return site.browser.request(method, f"/api/v1{path}", content=content, headers=headers)

        text = json.dumps(body)
        for media_type in [None, "text/plain", "application/x-www-form-urlencoded", "application/jsonp"]:
            assert_error(reply(text, media_type), "unsupported_media")
        for broken in ["", "{", text + "}", b"\xff"]:
            assert_error(reply(broken), "bad_json")
        for wrong in ["[]", "null", '"text"', json.dumps({**body, "extra": 1}), '{"page": NaN}']:
            assert_error(reply(wrong), "invalid_input")
        if path == "/speech/synthesize":  # there must be feedback to read aloud
            site.play("partial-answer")
        assert reply(text, "Application/JSON; charset=utf-8").status_code < 300

    @pytest.mark.parametrize(("method", "path", "body"), WITH_BODY)
    def test_every_key_is_required(self, site, method, path, body):
        site.start_question()
        for key in body:
            rest = {name: value for name, value in body.items() if name != key}
            assert_error(site.send(method, path, rest, "r1"), "invalid_input")

    @pytest.mark.parametrize(
        ("path", "key", "values"),
        [
            ("/sessions/current/consent", "speech", ["true", 1, None]),
            ("/sessions/current/chapter-consent", "chapter_processing", ["true", 1, None]),
            ("/books", "title", ["", " \t", None, 5, "a" * 81, "a\nb", "a\tb", "a\u2028b", "a\x85b"]),
            ("/books", "text", ["", " \n\t\u00a0\u2003", None, 5, "a" * 600_001, "🌱" * 600_001, "a\0b", "a\x0bb", "a\x7f"]),
            ("/books", "client_request_id", [None, 1, "r2", "R1", " r1"]),
            ("/bookmarks/seed", "page", ["2", 2.0, 2.5, True, None]),
            ("/challenges", "page", ["2", 2.5, True, None]),
            ("/challenges", "review_of", [1, False, ["q1"]]),
            ("/challenges/q1/source-view", "source_viewed", [False, 1, "true", None]),
            ("/challenges/q1/listen", "language", [None, 1, ["hi"]]),
            ("/attempts", "source_viewed", ["false", 0, None]),
            ("/attempts", "answer", ["", " \n\t\u00a0\u2003", None, 5, "a" * 10_001, "🌱" * 10_001]),
            ("/attempts", "client_request_id", [None, 1, "r2", "R1", " r1"]),
        ],
    )
    def test_values_are_never_converted(self, site, path, key, values):
        site.start_question()
        method, _, body = next(route for route in WITH_BODY if route[1] == path)
        before = [call for call in site.services.calls if call[0] != "resolve"]
        for value in values:
            assert_error(site.send(method, path, {**body, key: value}, "r1"), "invalid_input")
        assert [call for call in site.services.calls if call[0] != "resolve"] == before

    def test_the_longest_answer_fits_even_when_escaped(self, site):
        site.start_question()
        answer = "🌱" * 10_000
        content = json.dumps({**example("partial-answer")["request"], "answer": answer}, ensure_ascii=True)
        headers = {"Content-Type": "application/json", "X-Activity-ID": "r1"}
        assert site.browser.post("/api/v1/attempts", content=content, headers=headers).status_code == 200
        assert site.services.calls[-1][3] == answer

    @pytest.mark.parametrize(
        ("path", "code", "limit"), [("/attempts", "invalid_input", 128 * 1024), ("/books", "body_too_large", 4 * 1024 * 1024)]
    )
    def test_a_huge_body_is_refused_without_reading_it_all(self, site, path, code, limit):
        site.start_question()
        sent = 0

        def chunks():
            nonlocal sent
            for _ in range(1000):
                sent += 1
                yield b" " * 10_000

        headers = {"Content-Type": "application/json", "X-Activity-ID": "r1"}
        assert_error(site.browser.post(f"/api/v1{path}", content=chunks(), headers=headers), code)

        # A body of exactly the limit is fine, and one more space is not.
        body = json.dumps(next(route[2] for route in WITH_BODY if route[1] == path)).encode()
        full = body + b" " * (limit - len(body))
        assert site.browser.post(f"/api/v1{path}", content=full, headers=headers).status_code < 300
        assert_error(site.browser.post(f"/api/v1{path}", content=full + b" ", headers=headers), code)


class TestActivityId:
    @pytest.mark.parametrize("activity_id", ["a" * 65, "two words", "a.b", "a/b", "a\u0660".encode(), "a,b"])
    def test_a_badly_written_one_is_refused(self, site, activity_id):
        site.start()
        assert_error(site.send("GET", "/books/seed/pages/2", activity_id=activity_id), "invalid_input")

    @pytest.mark.parametrize(("method", "path", "body"), ROUTES)
    def test_every_route_refuses_it_before_doing_anything(self, site, method, path, body):
        site.start_question()
        before = len(site.services.calls)
        response = site.send(method, path, body, "two words")
        assert_error(response, "invalid_input")
        assert len(site.services.calls) == before and "Set-Cookie" not in response.headers

    @pytest.mark.parametrize("activity_id", [None, "act-1"])
    def test_starting_and_deleting_accept_none_or_a_good_one(self, site, activity_id):
        assert site.send("POST", "/sessions", {}, activity_id).status_code == 201
        assert site.send("DELETE", "/sessions/current", activity_id=activity_id).status_code == 204

    @pytest.mark.parametrize("activity_id", ["a", "A-z_09" + "x" * 58])
    def test_a_good_one_reaches_the_service(self, site, activity_id):
        site.start()
        assert site.send("GET", "/books/seed/pages/2", activity_id=activity_id).status_code == 200
        assert ("resolve", "token-1", activity_id) in site.services.calls

    @pytest.mark.parametrize(
        ("method", "path", "body"),
        [
            r
            for r in WRITES
            if r[1]
            in (
                "/books", "/books/b1", "/books/seed/missed", "/challenges/q1/replace",
                "/challenges/q1/answer", "/challenges/q1/listen",
                "/sessions/current/chapter-consent", "/scans/pages",
            )
        ],
    )
    def test_the_chapter_actions_need_one(self, site, method, path, body):
        site.start()
        assert_error(site.send(method, path, body), "invalid_input")
        assert site.services.calls[-1][0] == "resolve"

    @pytest.mark.parametrize("activity_id", [None, "different-id"])
    def test_an_answer_needs_the_matching_one(self, site, activity_id):
        site.start_question()
        response = site.send("POST", "/attempts", example("partial-answer")["request"], activity_id)
        assert_error(response, "invalid_input")
        assert not any(call[0] == "submit_attempt" for call in site.services.calls)


@pytest.mark.parametrize(
    ("page", "code"),
    [
        ("two", "invalid_input"), ("1.0", "invalid_input"), ("+1", "invalid_input"), ("%201", "invalid_input"),
        ("१", "invalid_input"), ("0", "not_found"), ("-1", "not_found"), ("3", "not_found"), ("9" * 5000, "not_found"),
        ("-", "invalid_input"), ("", "not_found"), ("000", "not_found"), ("-02", "not_found"), ("-" + "9" * 5000, "not_found"),
    ],
)
def test_pages_that_do_not_exist(site, page, code):
    site.start()
    assert_error(site.send("GET", f"/books/seed/pages/{page}"), code)


@pytest.mark.parametrize("page", ["02", "0000000002", "0" * 5000 + "2"])
def test_zeros_before_a_page_number_change_nothing(site, page):
    site.start()
    response = site.send("GET", f"/books/seed/pages/{page}")
    assert (response.status_code, response.json()) == (200, example("sample-page")["response"])
    assert site.services.calls[-1] == ("read_page", "seed", 2)


@pytest.mark.parametrize(
    ("changes", "code"),
    [({"answer": "Changed answer"}, "request_conflict"), ({"feedback_language": "fr"}, "request_conflict")],
)
def test_a_changed_answer_needs_a_new_id(site, changes, code):
    site.start_question()
    site.play("partial-answer")
    assert_error(site.play("partial-answer", **changes), code)


def test_refusals_from_the_services_pass_through(site):
    site.start()
    site.play("challenge")
    assert_error(site.play("partial-answer"), "consent_required")
    site.play("consent-granted")
    assert_error(site.play("partial-answer", feedback_language="fr"), "invalid_input")
    assert_error(site.play("challenge", page=1), "not_found")
    site.play("partial-answer")
    site.play("successful-retry")
    assert_error(site.send("PUT", "/challenges/q1/source-view", {"source_viewed": True}), "challenge_closed")
    assert_error(site.play("challenge", review_of="q1"), "review_not_due")
