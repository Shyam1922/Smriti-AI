"""Exercise the real question adapter with synthetic, in-memory provider replies."""
import hashlib
import json

import httpx
import pytest
from pydantic import BaseModel, SecretStr

from backend.app.integrations.sarvam.assessment import AssessmentError, complete
from backend.app.integrations.sarvam.generation import QuestionPart, generate_question
from backend.app.intelligence.generation import FALLBACK_HI, QuestionRejected, QuestionRule, ranges

pytestmark = pytest.mark.asyncio
PAGE = ("Roots absorb water from soil. ", "Stems move water to leaves.")


def reply():
    return {"ideas": [
        dict(first_segment=2, last_segment=2, quote="Stems move water.", criterion="Stems move water.",
             question="What do stems do?", label="Stem function", hint="Think about transport.", hint_hi="परिवहन पर सोचिए।"),
        dict(first_segment=1, last_segment=1, quote="Roots absorb water.", criterion="Roots absorb water.",
             question="What do roots do?", label="Root function", hint="Think about soil.", hint_hi="मिट्टी पर सोचिए।"),
    ], "language": "en"}


async def ask(data, sent, previous=None, page=PAGE, *, finish="stop"):
    def respond(request):
        sent.append(json.loads(request.content))
        message = {"role": "assistant", "content": data if isinstance(data, str) else json.dumps(data)}
        return httpx.Response(200, json={"choices": [{"finish_reason": finish, "message": message}]})

    return await generate_question(page, previous, 5, api_key=SecretStr("fake-test-key"),
                                   transport=httpx.MockTransport(respond))


async def test_provider_schema_and_ordered_pairs():
    sent = []
    previous = "What was the previous topic?"
    result = await ask(reply(), sent, previous)
    payload, = sent
    schema = payload["response_format"]["json_schema"]["schema"]
    assert list(schema["properties"]) == ["language", "ideas"]
    items = schema["properties"]["ideas"]
    assert items["minItems"] == items["maxItems"] == 2
    item = schema["$defs"][items["items"]["$ref"].split("/")[-1]]
    assert "description" not in item
    assert list(item["properties"]) == ["first_segment", "last_segment", "quote", "question", "criterion", "label", "hint", "hint_hi"]
    assert {"hint_hi", "quote"} <= set(item["required"])
    assert item["properties"]["quote"]["minLength"] == 1
    assert item["properties"]["quote"]["maxLength"] == 400
    assert payload["max_tokens"] == 1400
    assert hashlib.sha256(payload["messages"][0]["content"].encode()).hexdigest() == (
        "84feec49bba6c074ac6be1ca874d3f758baba0d3c4912fe1742e7461d337d748"
    )
    assert item["properties"]["question"]["maxLength"] == 145
    assert not schema["additionalProperties"] and not item["additionalProperties"]
    assert json.loads(payload["messages"][1]["content"]) == {
        "segments": [{"number": i, "text": s} for i, s in enumerate(PAGE, 1)],
        "previous_question": previous,
    }
    assert result.question == "What do roots do? What do stems do?"
    assert [i.model_dump() for i in result.ideas] == [
        {k: v for k, v in i.items() if k not in {"question", "quote"}} for i in reversed(reply()["ideas"])
    ]
    assert [span[2] for span in ranges(PAGE, result, previous)] == [s.strip() for s in PAGE]


def unfinished(count=2):
    return json.dumps({"language": "en", "ideas": reply()["ideas"][:count]})[:-1]


async def test_length_after_two_complete_ideas_and_blanks_closes_only_outer_object():
    sent = []
    result = await ask(unfinished() + "\n " * 2396, sent, finish="length")
    assert len(sent) == 1
    assert result.question == "What do roots do? What do stems do?"
    assert len(ranges(PAGE, result)) == 2


@pytest.mark.parametrize("raw,finish", [
    (unfinished()[:-12] + " ", "length"),  # inside the second idea
    (unfinished(1) + "\n", "length"),
    (unfinished(), "length"),
    (unfinished() + "} ", "length"),
    (unfinished() + " ", "stop"),
    (unfinished() + " ", "content_filter"),
    (unfinished().replace('"language":', '"language":"ta","language":') + " ", "length"),
])
async def test_other_cut_or_invalid_replies_still_fail(raw, finish):
    sent = []
    with pytest.raises(AssessmentError) as exc:
        await ask(raw, sent, finish=finish)
    assert exc.value.code == "no_question" and len(sent) == 1


async def test_non_question_caller_cannot_complete_a_cut_object():
    class OtherReply(BaseModel):
        numbers: list[int]

    def respond(request):
        message = {"role": "assistant", "content": '{"numbers":[1,2]  '}
        return httpx.Response(200, json={"choices": [{"finish_reason": "length", "message": message}]})

    with pytest.raises(AssessmentError, match="unavailable"):
        await complete({}, SecretStr("offline"), httpx.MockTransport(respond), 5, OtherReply)


@pytest.mark.parametrize("leak", ["none", "context", "persistent"])
async def test_only_leaked_context_can_be_removed(leak):
    page = ("Rain falls on soil. ", PAGE[0], "Green cells need sunlight. ", PAGE[1])
    data, sent = reply(), []
    data["ideas"][1].update(first_segment=1, last_segment=2)
    data["ideas"][0].update(first_segment=3, last_segment=4)
    if leak != "none":
        data["ideas"][1]["hint"] = page[0 if leak == "context" else 1].strip()
    result = await ask(data, sent, page=page)
    assert len(sent) == 1
    if leak == "none":
        assert [(i.first_segment, i.last_segment) for i in result.ideas] == [(1, 2), (3, 4)]
    elif leak == "context":
        assert [span[2] for span in ranges(page, result)] == [s.strip() for s in PAGE]
    else:
        with pytest.raises(QuestionRejected) as exc:
            ranges(page, result)
        assert exc.value.rule == QuestionRule.LEAK


@pytest.mark.parametrize("question,rejected", [
    ("Why do ROOTS absorb water from plants?", True),
    ("Why do roots absorb water?", False),
])
async def test_criterion_overlap_uses_distinct_words_and_inclusive_threshold(question, rejected):
    data, sent = reply(), []
    data["ideas"][1].update(question=question, criterion="Roots absorb water from soil, soil.")
    if rejected:
        with pytest.raises(QuestionRejected) as exc:
            await ask(data, sent)
        assert exc.value.rule == QuestionRule.CRITERION
    else:
        assert len(ranges(PAGE, await ask(data, sent))) == 2
    assert len(sent) == 1


async def test_wide_ranges_and_wrong_heading_repaired_before_sorting():
    page = ("Plant systems overview. ", PAGE[0], "Growth needs light. ", PAGE[1])
    data, sent = reply(), []
    data["ideas"][0].update(first_segment=1, last_segment=1)
    data["ideas"][1].update(first_segment=2, last_segment=10)
    result = await ask(data, sent, page=page)
    assert len(sent) == 1
    assert result.question == "What do roots do? What do stems do?"
    assert [(i.first_segment, i.last_segment) for i in result.ideas] == [(2, 2), (4, 4)]
    assert [s[2] for s in ranges(page, result)] == [s.strip() for s in PAGE]


@pytest.mark.parametrize("count", [2, 3])
async def test_joined_fact_uses_all_needed_segments(count):
    parts = ("Roots absorb water. ", "Soil supplies minerals. ", "Hairs increase uptake. ")[:count]
    page = (*parts, PAGE[1])
    data = reply()
    data["ideas"][1]["quote"] = "".join(parts).strip()
    result = await ask(data, [], page=page)
    assert [(i.first_segment, i.last_segment) for i in result.ideas] == [(1, count), (count + 1, count + 1)]
    assert ranges(page, result)[0][2] == "".join(parts).strip()


async def test_hindi_evidence_moves_off_heading():
    page = ("पौधों के भाग। ", "जड़ें पानी सोखती हैं। ", "तना पानी पहुँचाता है।")
    data = reply()
    data["language"] = "hi"
    data["ideas"][1].update(quote="जड़ें पानी सोखती हैं", question="जड़ें क्या करती हैं?")
    data["ideas"][0].update(quote="तना पानी पहुँचाता है", question="तना क्या करता है?")
    sent = []
    result = await ask(data, sent, page=page)
    assert "the page's own language, in Devanagari letters" in sent[0]["messages"][0]["content"]
    assert [s[2] for s in ranges(page, result)] == [p.strip() for p in page[1:]]


async def test_tamil_instruction_comes_from_page_only():
    page = ("வேர்கள் நீரை உறிஞ்சுகின்றன. ", "தண்டு நீரை இலைகளுக்கு எடுத்துச் செல்கிறது.")
    data, sent = reply(), []
    data["language"] = "ta"
    data["ideas"][1].update(quote=page[0], question="வேர்கள் என்ன செய்கின்றன?")
    data["ideas"][0].update(quote=page[1], question="தண்டு என்ன செய்கிறது?")
    result = await ask(data, sent, "English " * 80, page)
    assert sent[0]["messages"][0]["content"].endswith(
        "Write every quote, criterion and question in Tamil.\n"
        "Write label and hint in English, and hint_hi in Hindi with Devanagari letters."
    )
    assert result.language == "ta" and len(ranges(page, result)) == 2


async def test_quote_is_collapsed_before_length_check_and_only_used_for_location():
    data = reply()
    first = data["ideas"][1]
    first.update(quote="Roots" + "\n\t " * 200 + "absorb water.", first_segment=2, last_segment=2,
                 criterion="Plants drink through underground parts.")
    assert QuestionPart(**first).quote == "Roots absorb water."
    result = await ask(data, [])
    assert result.ideas[0].criterion == first["criterion"]
    assert ranges(PAGE, result)[0][2] == PAGE[0].strip()
    assert "quote" not in result.model_dump_json()


@pytest.mark.parametrize("hint", ["Latin", "१२३।", "", None])
async def test_missing_devanagari_uses_safe_hint(hint):
    data = reply()
    data["ideas"][0]["hint_hi"] = hint
    result = await ask(data, [])
    assert result.ideas[1].hint_hi == FALLBACK_HI


@pytest.mark.parametrize("enough_words", [True, False])
async def test_six_sentence_range_needs_three_distinct_shared_words(enough_words):
    page = ("Clouds bring rain. ", "Drops fall down. ", "Roots absorb water. ",
            "Flowers have petals. ", "Fruit contains seeds. ", "Birds carry fruit. ", PAGE[1])
    data = reply()
    data["ideas"][0].update(first_segment=7, last_segment=7)
    data["ideas"][1].update(last_segment=6, quote="".join(page[:6]))
    if not enough_words:
        data["ideas"][1]["criterion"] = "Roots absorb, roots absorb."
    result = await ask(data, [], page=page)
    if enough_words:
        assert ranges(page, result)[0][2] == "Roots absorb water."
    else:
        with pytest.raises(QuestionRejected) as exc:
            ranges(page, result)
        assert exc.value.rule == QuestionRule.RANGE


async def test_unmatched_quote_keeps_numbers_and_never_becomes_evidence():
    data = reply()
    data["ideas"][1].update(quote="Invented volcanic eruption.", criterion="Stems move water to leaves.")
    result = await ask(data, [])
    assert ranges(PAGE, result)[0][2] == PAGE[0].strip()
    assert "volcanic" not in result.model_dump_json()


async def test_missing_quote_rejected_without_retry():
    data, sent = reply(), []
    del data["ideas"][0]["quote"]
    with pytest.raises(AssessmentError) as exc:
        await ask(data, sent)
    assert exc.value.code == "no_question" and len(sent) == 1


@pytest.mark.parametrize("criterion,expected", [
    ("Rain fills rivers and lakes after storms each wet season.", 2),  # 7/10
    ("Rain fills rivers and lakes after drought each wet season.", 1),  # 6/10
    ("Glaciers move slowly downhill.", 1),
])
async def test_exact_threshold_or_keep_original(criterion, expected):
    page = ("Clouds gather overhead. ", "Rain fills rivers and lakes after storms. ", PAGE[1])
    data = reply()
    data["ideas"][1]["quote"] = criterion
    result = await ask(data, [], page=page)
    assert ranges(page, result)[0][2] == page[expected - 1].strip()


async def test_keep_original_at_seventy_percent_even_if_neighbour_adds_words():
    page = ("Rain fills rivers and lakes after storms. ", "Each wet season brings floods. ", PAGE[1])
    data = reply()
    data["ideas"][1]["quote"] = "Rain fills rivers and lakes after storms each wet season."
    result = await ask(data, [], page=page)
    assert ranges(page, result)[0][2] == page[0].strip()


async def test_neighbouring_reworded_facts_keep_separate_evidence():
    page = (PAGE[0], "The stems move water to leaves.")
    data, sent = reply(), []
    data["ideas"][1]["quote"] = "Roots absorb water from the soil."
    data["ideas"][0]["quote"] = "The stems move water from roots to leaves."
    result = await ask(data, sent, page=page)
    assert len(sent) == 1
    assert [span[2] for span in ranges(page, result)] == [s.strip() for s in page]


@pytest.mark.parametrize("candidates,original,expected", [
    (("Roots absorb. ", "Water. ", "Young roots absorb water through hairs. "), (1, 1), 3),
    (("Older roots absorb more water. ", "Young roots absorb water. "), (1, 1), 1),
    (("Older roots absorb more water. ", "Young roots absorb water. "), (1, 4), 2),
    (("Older roots absorb water. ", "Young roots absorb water. "), (2, 5), 2),
])
async def test_keep_qualifying_original_otherwise_break_search_ties(candidates, original, expected):
    page = (*candidates, PAGE[1])
    data = reply()
    data["ideas"][1].update(first_segment=original[0], last_segment=original[1])
    result = await ask(data, [], page=page)
    assert ranges(page, result)[0][2] == page[expected - 1].strip()


async def test_joined_limit_and_hindi():
    data = reply()
    data["language"] = "hi"
    for idea, letter in zip(data["ideas"], "कज"):
        idea["question"] = letter * 144 + "?"
    question = (await ask(data, [])).question
    assert len(question) == 291
    assert question == "ज" * 144 + "? " + "क" * 144 + "?"


@pytest.mark.parametrize("changes", [
    {"quote": "  "}, {"quote": "x" * 401}, {"hint_hi": "क" * 161}, {"quote": None},
    {"question": "x" * 146}, {"question": "  "}, {"question": "new\nline"},
    {"first_segment": "1"}, {"label": "x" * 81}, {"extra": "unexpected"},
])
async def test_provider_rejects_bad_idea_shape_without_retry(changes):
    data, sent = reply(), []
    data["ideas"][0].update(changes)
    with pytest.raises(AssessmentError) as exc:
        await ask(data, sent)
    assert exc.value.code == "no_question" and len(sent) == 1


async def test_missing_hindi_hint_is_not_accepted_as_a_legacy_reply():
    data, sent = reply(), []
    del data["ideas"][0]["hint_hi"]
    with pytest.raises(AssessmentError) as error:
        await ask(data, sent)
    assert error.value.code == "no_question" and len(sent) == 1
