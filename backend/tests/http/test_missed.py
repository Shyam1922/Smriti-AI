"""The route for "What you missed" passes on what it was given and adds nothing of its own."""
import pytest

PATH = "/books/seed/missed"


def test_the_service_gets_the_book_and_the_language(site):
    site.start()
    response = site.send("POST", PATH, {"language": "or"}, "look1")
    assert (response.status_code, response.json()) == (
        200,
        {"book_id": "seed", "items": [], "summary": None, "summary_language": None},
    )
    assert site.services.calls[-1] == ("open_missed", "seed", "or")


def test_a_book_that_is_not_theirs_does_not_exist(site):
    site.start()
    response = site.send("POST", "/books/b9/missed", {"language": "en"}, "look1")
    assert (response.status_code, response.json()["error"]["code"]) == (404, "not_found")


@pytest.mark.parametrize("body", [{}, {"language": None}, {"language": 1}, {"language": "en", "page": 1}, [], "en"])
def test_another_body_never_reaches_the_service(site, body):
    site.start()
    response = site.send("POST", PATH, body, "look1")
    assert (response.status_code, response.json()["error"]["code"]) == (422, "invalid_input")
    assert site.services.calls[-1][0] == "resolve"


def test_the_cookie_follows_only_the_first_time(site):
    site.start()
    site.wait(days=1)
    first = site.send("POST", PATH, {"language": "en"}, "look1")
    assert "smriti_session=token-1" in first.headers["Set-Cookie"]
    assert "Set-Cookie" not in site.send("POST", PATH, {"language": "en"}, "look1").headers
