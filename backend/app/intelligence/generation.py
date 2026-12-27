"""Strict, local validation. Model text never supplies the displayed evidence."""
import re
import unicodedata
from enum import Enum
from typing import Annotated

from pydantic import AfterValidator, Field, field_validator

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


def _require_devanagari(text: str) -> str:
    if not any(c.isalpha() and unicodedata.name(c, "").startswith("DEVANAGARI ") for c in text):
        raise ValueError("Missing Devanagari letter")
    return text


HindiHint = Annotated[str, Field(min_length=1, max_length=160), AfterValidator(_require_devanagari)]
FALLBACK_HI = "सवाल का जो हिस्सा छूट गया है, उसके बारे में फिर से सोचिए।"


class StoredIdea(GeneratedText):
    # Only pre-v0.7 snapshots can omit the Hindi hint.
    hint_hi: HindiHint | None = None
    criterion: str = Field(min_length=1, max_length=240)
    first_segment: int = Field(ge=1)
    last_segment: int = Field(ge=1)
    hint: str = Field(min_length=1, max_length=160)
    label: str = Field(min_length=1, max_length=80)


class Idea(StoredIdea):
    hint_hi: HindiHint


LanguageTag = Annotated[str, Field(
    pattern=r"^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-[A-Za-z]{2}|-[0-9]{3})?(?:-[A-Za-z0-9]{5,8}|-[0-9][A-Za-z0-9]{3})*$"
)]


class StoredGeneration(GeneratedText):
    question: str = Field(min_length=1, max_length=300)
    language: LanguageTag
    ideas: list[StoredIdea] = Field(min_length=2, max_length=2)


class Generation(StoredGeneration):
    ideas: list[Idea] = Field(min_length=2, max_length=2)


class QuestionRule(Enum):
    """Only these fixed names may reach the question rejection log."""
    SHAPE = "invalid_shape"
    QUESTION = "repeated_question"
    CRITERION = "repeated_criterion"
    RANGE = "invalid_segment_range"
    LENGTH = "insufficient_evidence"
    LEAK = "evidence_leaked"
    SOURCE = "invalid_evidence"
    LANGUAGE = "language_mismatch"


class QuestionRejected(ValueError):
    def __init__(self, rule: QuestionRule):
        self.rule = QuestionRule(rule)
        super().__init__(self.rule.value)


def ranges(segments, generated: StoredGeneration, previous=None):
    """Validate both ideas together, including hints leaking the other idea."""
    if previous and tokens(previous) == tokens(generated.question):
        raise QuestionRejected(QuestionRule.QUESTION)
    if len({tokens(i.criterion) for i in generated.ideas}) != 2:
        raise QuestionRejected(QuestionRule.CRITERION)
    spans, forbidden = [], set()
    last = 0
    for idea in generated.ideas:
        a, b = idea.first_segment - 1, idea.last_segment
        if not last <= a < b <= len(segments) or b-a > 3:
            raise QuestionRejected(QuestionRule.RANGE)
        last = b
        parts = segments[a:b]
        raw = "".join(parts)
        start = sum(map(len, segments[:a])) + len(raw) - len(raw.lstrip())
        excerpt = raw.strip()
        spans.append((start, start + len(excerpt), excerpt))
        words = tokens(excerpt)
        if len(words) < 3:
            raise QuestionRejected(QuestionRule.LENGTH)
        forbidden.add(words)
        forbidden.update(words[i:i+8] for i in range(len(words)-7))
        forbidden.update(w for w in map(tokens, parts) if len(w) >= 4)
    fields = [generated.question]
    for idea in generated.ideas:
        fields.extend((idea.label, idea.hint))
        if idea.hint_hi is not None:
            fields.append(idea.hint_hi)
    for field in fields:
        words = tokens(field)
        for length in {len(f) for f in forbidden}:
            if any(words[i:i+length] in forbidden for i in range(len(words)-length+1)):
                raise QuestionRejected(QuestionRule.LEAK)
    return spans


# A single section number needs punctuation. Nested numbers can end in a digit.
_NUMBERED = re.compile(r"\d+(?:[.)]|(?:\.\d+)+[.)]?)\s+")
_SENTENCE_END = re.compile(r"""[.!?।॥]["'”’)\]]*$""")


def _practice_text(raw, *, in_list, skip_headings):
    """Keep the source intact, removing a likely title only from the grading text."""
    lines = raw.splitlines()
    first = lines[0].strip()
    numbered = _NUMBERED.match(first)
    if (len(tokens(first)) <= 8 and not _SENTENCE_END.search(first)
            and not re.match(r"[-*+•‣▪]\s", first) and not in_list):
        # On the notes pass, preserve an ambiguous quantity like "2.5 litres
        # remain" instead of losing it as a section number.
        if len(lines) == 1:
            quantity = re.match(r"\d+\.\d+\s+(\S)", first)
            if skip_headings or (numbered and not (quantity and quantity[1].islower())):
                return ""
        if numbered and len(lines) > 1:
            following = lines[1].lstrip()
            # A decimal quantity may wrap onto a continuation line. Two
            # numbered lines can also share one segment in the PDF text.
            marker = numbered.group().strip()
            continuation = marker[-1].isdigit() and following[:1].islower()
            if not continuation and not _NUMBERED.match(following):
                raw = "\n".join(lines[1:])
    return " ".join(raw.split())


def _practice_ideas(segments, *, skip_headings):
    page = "".join(segments)
    numbered = {i for i, part in enumerate(segments) if _NUMBERED.match(part.lstrip())}
    ideas = []
    start = 0
    for index in range(len(segments)):
        raw = "".join(segments[start:index+1]).strip()
        in_list = start in numbered and (start-1 in numbered or index+1 in numbered)
        criterion = _practice_text(raw, in_list=in_list, skip_headings=skip_headings)
        if not criterion:
            start = index+1
            continue
        if len(tokens(criterion)) < 3:
            start = max(start, index-1)
            continue
        if len(raw) > 240 or page.count(raw) != 1:
            start = index+1
            continue
        label = "the first point" if not ideas else "the second point"
        ideas.append(Idea(criterion=criterion, first_segment=start+1, last_segment=index+1,
                          hint_hi=FALLBACK_HI, hint=f"Think back to {label} on the page.", label=label))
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
