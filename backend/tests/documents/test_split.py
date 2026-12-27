"""Splitting pasted text into pages, with the kinds of text students paste."""
import random

import pytest

from backend.app.documents.split import PAGE_LIMIT, split_pages

SENTENCE = "Warm air rises over the land and leaves low pressure behind it. "  # 64 characters


def one_page(text: str) -> list[str]:
    (page,) = split_pages(text)
    return page


@pytest.mark.parametrize(
    ("text", "segments"),
    [
        ("Roots absorb water. Stems carry it.", ["Roots absorb water. ", "Stems carry it."]),
        ("Really?! Yes... Good", ["Really?! ", "Yes... ", "Good"]),
        ("पानी ऊपर जाता है। फिर वह गिरता है॥ अंत", ["पानी ऊपर जाता है। ", "फिर वह गिरता है॥ ", "अंत"]),
        ("It is 2.5 metres long. The end.", ["It is 2.5 metres long. ", "The end."]),
        ('He said "go." Then he left (at 5.) Done', ['He said "go." ', "Then he left (at 5.) ", "Done"]),
        ("“Go.” Then «no.» End", ["“Go.” ", "Then «no.» ", "End"]),
        # Text copied from a PDF has a line end in the middle of a sentence.
        ("Roots absorb\nwater. Stems carry\r\nit up.", ["Roots absorb\nwater. ", "Stems carry\r\nit up."]),
        ("Photosynthesis\n\nPlants make food.", ["Photosynthesis\n\n", "Plants make food."]),
        ("Photosynthesis\r\n \t\r\nPlants make food.", ["Photosynthesis\r\n \t\r\n", "Plants make food."]),
        ("Causes:\n- Heavy taxes\n• Low pay\n  * Anger", ["Causes:\n", "- Heavy taxes\n", "• Low pay\n  ", "* Anger"]),
        ("1. Milk output grew.\n2) Farmers earned more", ["1. Milk output grew.\n", "2) Farmers earned more"]),
        ("  \n Roots. Stems. \n", ["  \n Roots. ", "Stems. \n"]),
        ("One sentence only", ["One sentence only"]),
        # A cut here would separate a vowel sign from its letter.
        ("Roots. \u093fstems", ["Roots. \u093fstems"]),
    ],
)
def test_segments(text, segments):
    assert one_page(text) == segments


def test_pages_hold_whole_segments_up_to_the_limit():
    pages = split_pages(SENTENCE * 40)
    assert [len(page) for page in pages] == [18, 18, 4]
    assert all(segment == SENTENCE for page in pages for segment in page)


def test_a_page_can_be_exactly_full():
    segment = "a" * (PAGE_LIMIT // 2 - 2) + ". "
    assert [len(page) for page in split_pages(segment * 2)] == [2]
    assert [len(page) for page in split_pages(segment * 2 + "b")] == [2, 1]


def test_a_short_last_page_borrows_a_sentence():
    assert [len(page) for page in split_pages(SENTENCE * 19)] == [17, 2]


def test_the_last_page_borrows_only_what_fits():
    long = "a" * 1190 + "."
    assert [len(page) for page in split_pages(SENTENCE * 3 + long)] == [3, 1]


def test_long_notes_without_full_stops_are_cut_at_their_lines():
    pages = split_pages("Roots absorb water\n" * 120)
    assert [len(page) for page in pages] == [63, 57]


def test_one_very_long_sentence_gets_its_own_page():
    long = "a" * (PAGE_LIMIT + 1) + ". "
    assert split_pages("Roots. Stems. " + long + "Leaves. Buds.") == [["Roots. ", "Stems. "], [long], ["Leaves. ", "Buds."]]


def test_nothing_is_lost_from_any_text():
    parts = ["Roots ", ".", ". ", "\n", "\r\n", "\r", "\n\n", "\n- ", "\n2) ", "1. ", "।", " \t", "पानी", "ि", "😀",
             "🏽", "\u200d", '"', "?” ", "x" * 400, "word " * 80, "a line of words here\n" * 40]
    choose = random.Random(4)
    for _ in range(3000):
        text = "".join(choose.choices(parts, k=choose.randint(1, 25)))
        if not text.strip():
            continue
        pages = split_pages(text)
        assert "".join(segment for page in pages for segment in page) == text
        assert all(segment.strip() for page in pages for segment in page)
        assert all(len(page) == 1 or sum(map(len, page)) <= PAGE_LIMIT for page in pages)
