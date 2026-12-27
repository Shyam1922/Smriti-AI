"""Splits a pasted chapter into pages. Nothing is changed, lost or sent anywhere.

The rules are in contracts/v0.4/data-contract.md, "Pages and evidence".
"""
import re
import unicodedata
from collections.abc import Iterable

PAGE_LIMIT = 1200  # characters

_LINE_END = r"(?>\r\n|\r|\n)"
_CLOSING = re.escape("\"'" + "".join(c for c in map(chr, range(0x10000)) if unicodedata.category(c) in ("Pe", "Pf")))
_SENTENCE_END = rf"(?<![.!?।॥])[.!?।॥]++[{_CLOSING}]*+(?=\s|\Z)"
_BLANK_LINE = rf"{_LINE_END}[ \t]*+{_LINE_END}"
_LIST_ITEM_NEXT = rf"{_LINE_END}(?=[ \t]*+(?:[-*+•‣▪]|[0-9]++[.)])[ \t])"
_END = re.compile(f"{_SENTENCE_END}|{_BLANK_LINE}|{_LIST_ITEM_NEXT}")
_LIST_NUMBER = re.compile(r"(?:\A|(?<=[\r\n]))[ \t]*+[0-9]++[.)](?=[ \t])")
_EACH_LINE_END = re.compile(_LINE_END)
_NOT_SPACE = re.compile(r"\S")


def split_pages(text: str) -> list[list[str]]:
    """The segments of each page, such as sentences or list items, in order.

    Joining every segment gives back exactly the same text. A segment that is too
    long for a page gets a page of its own. The text must not be blank.
    """
    pages: list[list[str]] = []
    size = 0
    for segment in _segments(text):
        if not pages or size + len(segment) > PAGE_LIMIT:
            pages.append([])
            size = 0
        pages[-1].append(segment)
        size += len(segment)

    # A question needs two segments, so the last page borrows one if it can.
    if len(pages) > 1 and len(pages[-1]) == 1 and len(pages[-2]) > 2:
        if len(pages[-2][-1]) + size <= PAGE_LIMIT:
            pages[-1].insert(0, pages[-2].pop())
    return pages


def _segments(text: str) -> list[str]:
    # The full stop in "1. Roots" doesn't end a sentence.
    numbers = {match.end() for match in _LIST_NUMBER.finditer(text)}
    ends = (match.end() for match in _END.finditer(text) if match.end() not in numbers)
    segments = []
    for segment in _cut(text, ends):
        if len(segment) > PAGE_LIMIT:
            segments += _cut(segment, (match.end() for match in _EACH_LINE_END.finditer(segment)))
        else:
            segments.append(segment)
    return segments


def _cut(text: str, ends: Iterable[int]) -> list[str]:
    """Cuts after each end and the spaces that follow it, so every piece starts with a visible character."""
    first = _NOT_SPACE.search(text)
    last = first.start() if first else len(text)  # spaces at the start stay with the first piece
    pieces, start = [], 0
    for end in ends:
        if end <= last:
            continue
        following = _NOT_SPACE.search(text, end)
        if not following:
            break
        last = following.start()
        if not _joins(text[last]):
            pieces.append(text[start:last])
            start = last
    return [*pieces, text[start:]]


def _joins(character: str) -> bool:
    """Whether it belongs to the character before it, such as a vowel sign or a skin tone."""
    return (
        unicodedata.category(character).startswith("M")
        or character in "\u200c\u200d\uff9e\uff9f"
        or "\U0001f3fb" <= character <= "\U0001f3ff"
        or "\U000e0020" <= character <= "\U000e007f"
    )
