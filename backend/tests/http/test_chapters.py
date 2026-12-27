"""The five chapter routes give the approved replies and pass on exactly what they were given."""
from datetime import timedelta

import pytest

from backend.tests.http.sample_services import CHAPTER_CASES, CHAPTER_STEPS


def play(site, case):
    activity_id = case.get("request_headers", {}).get("X-Activity-ID")
    return site.send(case["method"], case["path"].removeprefix("/api/v1"), case["request"], activity_id)


def assert_approved(response, case):
    assert response.status_code == case["status"]
    if case["response"] is None:
        assert response.content == b""
    else:
        assert response.json() == case["response"]


def test_the_approved_examples(site):
    site.start()
    names = ["sample-only", "created", "creation-replay", "permission", "replaced", "replacement-replay", "library", "deleted"]
    for name in names:
        assert_approved(play(site, CHAPTER_STEPS[name]), CHAPTER_STEPS[name])
    sent = CHAPTER_STEPS["created"]["request"]
    assert [call for call in site.services.calls if call[0] not in ("start", "resolve")] == [
        ("list_books",),
        ("add_book", "add1", sent["title"], sent["text"]),
        ("add_book", "add1", sent["title"], sent["text"]),
        ("set_chapter_consent", True),
        ("replace_challenge", "q1"),
        ("replace_challenge", "q1"),
        ("list_books",),
        ("delete_book", "b1"),
    ]


@pytest.mark.parametrize("name", ["shared", "not_found"])
def test_a_book_that_is_not_theirs_does_not_exist(site, name):
    site.start()
    response = play(site, CHAPTER_CASES[name])
    assert (response.status_code, response.json()["error"]["code"]) == (404, "not_found")


@pytest.mark.parametrize(
    ("title", "text"),
    [
        ("  पौधे 🌱 ", "  Roots.\r\n\tStems.\r\n\n "),
        ("a" * 80, "🌱" * 600_000),
        ("<b>Plants</b>", "\u2028\u200b<script>"),
    ],
)
def test_a_chapter_arrives_unchanged(site, title, text):
    site.start()
    body = {"client_request_id": "add1", "title": title, "text": text}
    assert site.send("POST", "/books", body, "add1").status_code == 201
    assert site.services.calls[-1] == ("add_book", "add1", title, text)


def test_the_cookie_follows_a_chapter_action_only_the_first_time(site):
    site.start()
    for name in ["created", "permission", "replaced", "deleted"]:
        site.wait(days=1)
        first = play(site, CHAPTER_STEPS[name])
        assert "smriti_session=token-1" in first.headers["Set-Cookie"], name
    site.now += timedelta(days=1)
    assert "Set-Cookie" not in site.send("GET", "/books", activity_id="list").headers
