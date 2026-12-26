"""Finds which exact sentence of the page supports each idea, or nothing if there is any doubt."""
import unicodedata
from dataclasses import dataclass

from ..database.sample_book import BOOK_ID, owns_excerpt
from ..schemas.records import Evidence, Page


@dataclass(frozen=True)
class RequiredIdea:
    idea_id: str
    start: int
    end: int
    excerpt: str


def _between_words(text: str, position: int) -> bool:
    """Whether the text can be cut here without splitting a letter, such as बी or an emoji.

    Python can't find letter boundaries by itself, so this accepts only the ends
    of the text and the edge of a space.
    """
    if position in (0, len(text)):
        return True
    before, after = text[position - 1], text[position]
    joins = unicodedata.category(after).startswith("M") or after in "\u200c\u200d"
    return (before.isspace() or after.isspace()) and not joins and before + after != "\r\n"


def _locate(page: Page, idea: RequiredIdea) -> Evidence | None:
    text, start, end = page.text, idea.start, idea.end
    # A correct location alone cannot tie the sentence to the judged idea.
    if page.book_id == BOOK_ID and not owns_excerpt(idea.idea_id, idea.excerpt):
        return None
    if not 0 <= start < end <= len(text) or text[start:end] != idea.excerpt:
        return None
    if not _between_words(text, start) or not _between_words(text, end):
        return None
    # A sentence that appears twice doesn't say which one is meant.
    if text.find(idea.excerpt) != start or text.find(idea.excerpt, start + 1) != -1:
        return None
    return Evidence(page=page.page, start=start, end=end, excerpt=idea.excerpt)


def verify(page: Page, ideas: list[RequiredIdea]) -> list[Evidence | None]:
    """One place for each idea, in page order. Overlapping or unordered ones are left out."""
    found, last_end = [], 0
    for idea in ideas:
        evidence = _locate(page, idea)
        if evidence and evidence.start < last_end:
            evidence = None
        if evidence:
            last_end = evidence.end
        found.append(evidence)
    return found
