import pytest

from backend.app.intelligence.generation import Generation, ranges

SEGMENTS = ("Dr. ", "Verghese Kurien led the White Revolution. ", "Farmers gained stronger cooperatives.")


def make(question="What did Dr. Kurien achieve?", **changes):
    first = dict(criterion="leadership", label="leadership", hint="Who was involved?", hint_hi="कौन शामिल था?",
                 first_segment=1, last_segment=2)
    first.update(changes)
    return Generation(question=question, language="en", ideas=[
        first, dict(criterion="change", label="change", hint="What changed?", hint_hi="क्या बदला?", first_segment=3, last_segment=3)
    ])


def test_short_fragments_are_allowed_and_exact_source_is_preserved():
    parts = ("Dr.\r\n", *SEGMENTS[1:])
    spans = ranges(parts, make())
    assert spans[0] == (0, len(parts[0]+parts[1])-1, (parts[0]+parts[1]).strip())
    assert ranges(("Photosynthesis\n", *parts[1:]), make("What is Photosynthesis?"))


@pytest.mark.parametrize("change", [
    {"first_segment":True}, {"last_segment":0}, {"last_segment":3}, {"last_segment":1},
    {"criterion":"Change!"}, {"label":"Farmers gained stronger cooperatives?"},
    {"hint_hi": "सोचिए Farmers gained stronger cooperatives."},
    {"hint":"Verghese Kurien led the White Revolution?"},
    {"question":"How did FARMERS gained stronger cooperatives?"},
    {"question":"  "}, {"label":"invalid\nword"}, {"extra":"unknown"}, {"hint":"x"*161},
])
def test_invalid_or_leaking_output(change):
    with pytest.raises(ValueError):
        ranges(SEGMENTS, make(**change))


def test_any_eight_and_repeated_question():
    with pytest.raises(ValueError):
        ranges(("Dr. ", "one two three four five six seven eight nine ten. ", SEGMENTS[2]),
               make("Why two three four five six seven eight nine?"))
    with pytest.raises(ValueError):
        ranges(SEGMENTS, make(), "WHAT did Dr Kurien achieve!")


def test_three_word_minimum_and_overlap():
    with pytest.raises(ValueError):
        ranges(("One ", "two. ", SEGMENTS[2]), make())
    with pytest.raises(ValueError):
        ranges(SEGMENTS, make(first_segment=2, last_segment=3))
