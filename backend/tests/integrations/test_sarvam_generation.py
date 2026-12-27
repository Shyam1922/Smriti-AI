"""Exercise the real question adapter with synthetic, in-memory provider replies."""
import json

import httpx
import pytest
from pydantic import SecretStr

from backend.app.integrations.sarvam.assessment import AssessmentError
from backend.app.integrations.sarvam.generation import generate_question
from backend.app.intelligence.generation import ranges

pytestmark = pytest.mark.asyncio
PAGE = ("Roots absorb water from soil. ", "Stems move water to leaves.")


def reply():
    return {"ideas": [
        dict(first_segment=2, last_segment=2, criterion="Stems move water.",
             question="What do stems do?", label="Stem function", hint="Think about transport.", hint_hi="परिवहन पर सोचिए।"),
        dict(first_segment=1, last_segment=1, criterion="Roots absorb water.",
             question="What do roots do?", label="Root function", hint="Think about soil.", hint_hi="मिट्टी पर सोचिए।"),
    ], "language": "en"}


async def ask(data, sent, previous=None, page=PAGE):
    def respond(request):
        sent.append(json.loads(request.content))
        message = {"role": "assistant", "content": json.dumps(data)}
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": message}]})

    return await generate_question(page, previous, 5, api_key=SecretStr("fake-test-key"),
                                   transport=httpx.MockTransport(respond))


async def test_provider_schema_and_ordered_pairs():
    sent = []
    previous = "What was the previous topic?"
    result = await ask(reply(), sent, previous)
    payload, = sent
    schema = payload["response_format"]["json_schema"]["schema"]
    assert list(schema["properties"]) == ["ideas", "language"]
    items = schema["properties"]["ideas"]
    assert items["minItems"] == items["maxItems"] == 2
    item = schema["$defs"][items["items"]["$ref"].split("/")[-1]]
    assert "description" not in item
    assert list(item["properties"]) == ["first_segment", "last_segment", "criterion", "question", "label", "hint", "hint_hi"]
    assert "hint_hi" in item["required"]
    assert item["properties"]["question"]["maxLength"] == 145
    assert not schema["additionalProperties"] and not item["additionalProperties"]
    assert json.loads(payload["messages"][1]["content"]) == {
        "segments": [{"number": i, "text": s} for i, s in enumerate(PAGE, 1)],
        "previous_question": previous,
    }
    assert result.question == "What do roots do? What do stems do?"
    assert [i.model_dump() for i in result.ideas] == [
        {k: v for k, v in i.items() if k != "question"} for i in reversed(reply()["ideas"])
    ]
    assert [span[2] for span in ranges(PAGE, result, previous)] == [s.strip() for s in PAGE]


async def test_joined_limit_and_hindi():
    data = reply()
    data["language"] = "hi"
    for idea, letter in zip(data["ideas"], "कज"):
        idea["question"] = letter * 144 + "?"
    question = (await ask(data, [])).question
    assert len(question) == 291
    assert question == "ज" * 144 + "? " + "क" * 144 + "?"


@pytest.mark.parametrize("changes", [
    {"hint_hi": "Latin"}, {"hint_hi": "१२३।"}, {"hint_hi": "क" * 161}, {"hint_hi": None},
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
