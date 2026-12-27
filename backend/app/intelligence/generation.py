"""Strict, local validation. Model text never supplies the displayed evidence."""
import re
import unicodedata

from pydantic import Field, field_validator

from ..schemas.assessment import StrictRecord


def tokens(text: str) -> tuple[str, ...]:
    words = []
    for word in text.casefold().split():
        start, end = 0, len(word)
        while start < end and unicodedata.category(word[start]).startswith("P"):
            start += 1
        while start < end and unicodedata.category(word[end-1]).startswith("P"):
            end -= 1
        if start < end:
            words.append(word[start:end])
    return tuple(words)


class GeneratedText(StrictRecord):
    @field_validator("*", check_fields=False)
    @classmethod
    def clean(cls, value):
        if isinstance(value, str) and (
            not tokens(value) or any(unicodedata.category(c) in ("Cc", "Cs") for c in value)
        ):
            raise ValueError("Invalid generated text")
        return value


class Idea(GeneratedText):
    criterion: str = Field(min_length=1, max_length=240)
    first_segment: int = Field(ge=1)
    last_segment: int = Field(ge=1)
    hint: str = Field(min_length=1, max_length=160)
    label: str = Field(min_length=1, max_length=80)


class Generation(GeneratedText):
    question: str = Field(min_length=1, max_length=300)
    language: str = Field(pattern=r"^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-[A-Za-z]{2}|-[0-9]{3})?(?:-[A-Za-z0-9]{5,8}|-[0-9][A-Za-z0-9]{3})*$")
    ideas: list[Idea] = Field(min_length=2, max_length=2)


def ranges(segments, generated: Generation, previous=None):
    """Validate both ideas together, including hints leaking the other idea."""
    if previous and tokens(previous) == tokens(generated.question):
        raise ValueError("Repeated question")
    if len({tokens(i.criterion) for i in generated.ideas}) != 2:
        raise ValueError("Repeated criterion")
    spans, forbidden = [], set()
    last = 0
    for idea in generated.ideas:
        a, b = idea.first_segment - 1, idea.last_segment
        if not last <= a < b <= len(segments) or b-a > 3:
            raise ValueError("Invalid segment range")
        last = b
        parts = segments[a:b]
        raw = "".join(parts)
        start = sum(map(len, segments[:a])) + len(raw) - len(raw.lstrip())
        excerpt = raw.strip()
        spans.append((start, start + len(excerpt), excerpt))
        words = tokens(excerpt)
        if len(words) < 3:
            raise ValueError("Insufficient evidence")
        forbidden.add(words)
        forbidden.update(words[i:i+8] for i in range(len(words)-7))
        forbidden.update(w for w in map(tokens, parts) if len(w) >= 4)
    for field in [generated.question, *(x for i in generated.ideas for x in (i.label, i.hint))]:
        words = tokens(field)
        for length in {len(f) for f in forbidden}:
            if any(words[i:i+length] in forbidden for i in range(len(words)-length+1)):
                raise ValueError("Evidence leaked")
    return spans


def _practice_ideas(segments, *, skip_headings):
    page = "".join(segments)
    ideas = []
    start = 0
    for index, segment in enumerate(segments):
        line = segment.strip()
        # A short standalone title must not be joined to the next fact.
        if (skip_headings and len(tokens(line)) <= 8 and len(line.splitlines()) == 1
                and not re.search(r"""[.!?।॥]["'”’)\]]*$""", line)
                and not re.match(r"(?:[-*+•‣▪]|\d+[.)])\s", line)):
            start = index+1
            continue
        raw = "".join(segments[start:index+1]).strip()
        if len(tokens(raw)) < 3:
            start = max(start, index-1)
            continue
        if len(raw) > 240 or page.count(raw) != 1:
            start = index+1
            continue
        label = "the first point" if not ideas else "the second point"
        ideas.append(Idea(criterion=raw, first_segment=start+1, last_segment=index+1,
                          hint=f"Think back to {label} on the page.", label=label))
        start = index+1
        if len(ideas) == 2:
            break
    return ideas


async def practice_generate(segments, previous, seconds):
    """Deterministic recall exercise for the clearly labelled offline demo."""
    ideas = _practice_ideas(segments, skip_headings=True)
    if len(ideas) < 2:
        # Unpunctuated notes may themselves be the only available evidence.
        ideas = _practice_ideas(segments, skip_headings=False)
    hindi = bool(re.search(r"[\u0900-\u097f]", "".join(segments)))
    questions = (("इस पन्ने की दो मुख्य बातें क्या हैं?", "दोनों बातों को अपने शब्दों में कैसे समझाएँगे?")
                 if hindi else ("What two points do you remember from this page?",
                                "How would you explain both points in your own words?"))
    return Generation(question=questions[previous == questions[0]], language="hi" if hindi else "en", ideas=ideas)
