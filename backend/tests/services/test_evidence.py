"""A sentence is highlighted only if its place in the page is certain."""
import json
from pathlib import Path

import pytest

from backend.app.schemas.records import Page
from backend.app.services.evidence import RequiredIdea, verify

FIXTURES = Path(__file__).parents[3] / "contracts" / "fixtures" / "v0.3"
TEXT = "One two. Three four. One two."


def located(text, *spans):
    page = Page(book_id="b", page=4, total_pages=9, language="en", text=text, recall_available=True)
    ideas = [
        RequiredIdea(str(number), start, end, excerpt[0] if excerpt else text[max(start, 0):end])
        for number, (start, end, *excerpt) in enumerate(spans)
    ]
    return [found and (found.start, found.end, found.excerpt) for found in verify(page, ideas)]


@pytest.mark.parametrize("name", ["evidence-devanagari", "evidence-emoji", "invalid-grapheme"])
def test_the_approved_examples(name):
    case = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
    span = case["evidence"]
    [found] = verify(Page(**case["page"]), [RequiredIdea("i", span["start"], span["end"], span["excerpt"])])
    assert (found and found.model_dump()) == (span if case.get("expect", {}).get("valid", True) else None)


def test_a_certain_place_is_found():
    assert located(TEXT, (9, 20)) == [(9, 20, "Three four.")]
    assert located("Whole page", (0, 10)) == [(0, 10, "Whole page")]


@pytest.mark.parametrize(
    "span",
    [
        (9, 20, "Three  four."), (9, 20, "Three"), (9, 20, "three four."), (-1, 8, "One two."), (9, 9, ""), (20, 9, ""),
        (9, 99, "Three four. One two."), (10, 20), (9, 19), (0, 8), (21, 29),
    ],
)
def test_any_doubt_hides_it(span):
    assert located(TEXT, span) == [None]


@pytest.mark.parametrize(
    ("text", "span"),
    [
        ("a \u0301b", (0, 2)),  # an accent sits on the space
        ("a \u200db", (2, 4)),
        ("a\r\nb", (0, 2)),
        ("बी ज", (0, 1)),
        ("🇮🇳 x", (0, 1)),
        ("👩‍🌾 x", (0, 2)),
    ],
)
def test_letters_are_never_split(text, span):
    assert located(text, span) == [None]


def test_places_never_overlap_or_go_backwards():
    text = "One two three four"
    assert located(text, (0, 7), (4, 13)) == [(0, 7, "One two"), None]
    assert located(text, (8, 13), (0, 3)) == [(8, 13, "three"), None]
    assert located(text, (0, 3), (0, 3)) == [(0, 3, "One"), None]
    assert located(text, (0, 3, "wrong"), (4, 7)) == [None, (4, 7, "two")]
