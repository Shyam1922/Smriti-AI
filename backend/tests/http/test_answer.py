"""The route for "I don't know" passes on what it was given and adds nothing of its own."""
import pytest

PATH = "/challenges/q1/answer"


def test_the_service_gets_the_question(site):
    site.start_question()
    response = site.send("POST", PATH, {}, "answer1")
    assert response.status_code == 200
    body = response.json()
    assert list(body) == ["challenge_id", "ideas"] and body["challenge_id"] == "q1"
    assert [list(idea) for idea in body["ideas"]] == [["idea_id", "answer", "evidence"]] * 2
    assert site.services.calls[-1] == ("reveal_answer", "q1")


def test_it_needs_no_permission(site):
    site.start()
    site.send("POST", "/challenges", {"book_id": "seed", "page": 2, "review_of": None}, "ask1")
    assert site.send("POST", PATH, {}, "answer1").status_code == 200


def test_a_question_that_is_not_theirs_does_not_exist(site):
    site.start()
    response = site.send("POST", "/challenges/q9/answer", {}, "answer1")
    assert (response.status_code, response.json()["error"]["code"]) == (404, "not_found")


@pytest.mark.parametrize("body", [{"page": 1}, {"answer": "x"}, [], "en"])
def test_another_body_never_reaches_the_service(site, body):
    site.start_question()
    response = site.send("POST", PATH, body, "answer1")
    assert (response.status_code, response.json()["error"]["code"]) == (422, "invalid_input")
    assert site.services.calls[-1][0] == "resolve"


def test_other_replies_never_hold_the_answer(site):
    site.start_question()
    site.send("POST", PATH, {}, "answer1")
    for method, path in (("GET", "/reader/open"), ("GET", "/books")):
        assert "Seeds age slowly." not in site.send(method, path).text
