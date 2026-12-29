"""Real v0.4 services and the injected splitter. No real provider or credentials."""
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from pydantic import SecretStr

from backend.app.core.errors import ServiceError
from backend.app.database.sqlite import transaction
from backend.app.documents.split import split_pages
from backend.app.integrations.sarvam.generation import generate_question
from backend.app.intelligence.generation import practice_generate
from backend.app.schemas.assessment import ChapterReply
from backend.app.services import books
from backend.app.services.assessment import ask_sarvam
from backend.app.services.bundle import Services
from backend.tests.services.conftest import refuses

pytestmark = pytest.mark.asyncio
_CONTRACTS = Path(__file__).parents[3] / "contracts/fixtures"
FIXTURES = json.loads((_CONTRACTS / "v0.4/scenarios.json").read_text("utf8"))
# The v0.5 draft allows a whole book, so it replaces the case that is too large.
_NEWER = {case["name"]: case for case in json.loads((_CONTRACTS / "v0.5/scenarios.json").read_text("utf8"))["cases"]}
FIXTURES["cases"] = [_NEWER.get(case["name"], case) for case in FIXTURES["cases"]]
STEPS = {step["name"]: step for step in FIXTURES["steps"]}
TEXT = STEPS["created"]["request"]["text"]


def configure(w, **options):
    w.services = Services(w.path, options.pop("check", w.check), lambda: w.now,
                          offline_demo=options.pop("offline", True), split_pages=split_pages, **options)
    return w.services


async def add(s, key="add1", text=TEXT, title="Plant transport"):
    return await s.world.services.books.add_book(await s._context(key), key, title, text)


async def grant(s, allowed=True, key=None):
    return await s.world.services.sessions.set_chapter_consent(await s._context(key or s.world.new_id()), allowed)


async def start(s, book, key="start", review=None):
    return await s.world.services.challenges.create_challenge(await s._context(key), book, 1, review)


async def swap(s, q, key="swap"):
    return await s.world.services.challenges.replace_challenge(await s._context(key), q.challenge_id)


async def library(s):
    return await s.world.services.books.list_books(await s._context(None))


async def remove(s, book, key="delete"):
    return await s.world.services.books.delete_book(await s._context(key), book)


async def test_full_cycle(world):
    configure(world)
    s = await world.visitor()
    assert (await library(s)).chapter_processing is None
    creation = await add(s)
    book = creation.book.book_id
    assert creation.created and not (await add(s)).created
    assert (await s.read(1, book=book)).text == TEXT
    with refuses("consent_required"):
        await start(s, book)
    await grant(s)
    q = (await start(s, book)).challenge
    assert not (await start(s, book)).created
    assert not (await start(s, book, "resume")).created
    await s.look(q)
    changed = await swap(s, q)
    q2 = changed.challenge
    assert q2.question != q.question and q2.source_viewed
    assert not (await swap(s, q)).created
    assert (await library(s)).replaceable_ids == (q2.challenge_id,)
    with refuses("challenge_closed"):
        await s.answer(q)
    with refuses("challenge_closed"):
        await start(s, book)
    args = dict(text=STEPS["assisted-grade"]["request"]["answer"], id="a")
    grade = await s.answer(q2, **args)
    assert grade == await s.answer(q2, **args)
    assert grade.result == "partial" and grade.ideas[1].message == "This idea is missing."
    assert [i.evidence.excerpt for i in grade.ideas] == [p.strip() for p in split_pages(TEXT)[0]]
    assert (grade.next_review_at-grade.assessed_at).total_seconds() == 600
    with refuses("replacement_unavailable"):
        await swap(s, q2, "another")
    await s.save_place(2)
    opening = await s.open()
    assert opening.book.book_id == "seed" and opening.open_challenge.book_id == book
    seed, _ = await s.ask()
    await s.answer(seed, verdict=("covered", "missing"))
    world.wait(minutes=11)
    assert len((await s.due()).due_reviews) == 2
    due = await start(s, book, "due", q2.challenge_id)
    assert due.created and not due.challenge.source_viewed and due.challenge.question == q2.question
    assert (await s.answer(due.challenge, text=TEXT)).result == "complete"
    await remove(s, book)
    with refuses("request_conflict"):
        await add(s)
    with refuses("not_found"):
        await s.answer(q2, **args)
    assert (await s.open()).book.book_id == "seed"
    assert len((await s.due()).due_reviews) == 1
    assert not world.rows("session_usage") and not world.rows("generated_questions")
    assert world.rows("books", "book_id") == [("seed",)]
    with transaction(world.path) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()


async def test_private_isolation_and_headers(world):
    configure(world)
    s, stranger = await world.visitor(), await world.visitor()
    b = (await add(s)).book.book_id
    await grant(s)
    q = (await start(s, b)).challenge
    assert len((await library(stranger)).books) == 1
    for action in (stranger.read(1, book=b), stranger.save_place(1, b), start(stranger, b, None),
                   stranger.look(q), stranger.answer(q), swap(stranger, q), remove(stranger, b), remove(s, "seed")):
        with refuses("not_found"):
            await action
    with refuses("invalid_input"):
        await start(s, b, None)
    with refuses("request_conflict"):
        await add(s, title="Different")
    with refuses("request_conflict"):
        await grant(s, key="start")
    with refuses("request_conflict"):
        await s.answer(q, id="start")
    await world.services.sessions.delete_session(s.token)
    assert not world.rows("private_books") and not world.rows("generated_questions")


async def test_capacity_atomic_and_boundaries(world):
    configure(world)
    s = await world.visitor()
    for text in ["🌱"*600_001, " ", "a\x00b", "\ud800"]:
        with refuses("invalid_input"):
            await add(s, text=text)
    b = (await add(s, text="🌱"*600_000)).book
    assert not (await s.read(1, book=b.book_id)).recall_available
    with refuses("not_found"):
        await start(s, b.book_id)
    for i in range(3):
        await add(s, f"b{i}")
    results = await asyncio.gather(add(s, "fifth"), add(s, "sixth"), return_exceptions=True)
    assert [r.code for r in results if isinstance(r, ServiceError)] == ["book_limit"]
    assert not (await add(s, text="🌱"*600_000)).created
    assert len((await library(s)).books) == 6
    await remove(s, b.book_id)
    assert (await add(s, "new")).created
    world.wait(days=15)
    await world.services.sessions.delete_expired()
    assert not world.rows("private_books") and not world.rows("chapter_actions")


async def test_s1_long_notes_after_restart(world):
    configure(world)
    s = await world.visitor()
    raw = "".join(f"Line {i} includes a fact\r\n" for i in range(120))
    b = (await add(s, text=raw)).book
    configure(world)
    pages = [await s.read(i, book=b.book_id) for i in range(1, b.total_pages+1)]
    assert len(pages) > 1 and all(p.recall_available for p in pages)
    assert "".join(p.text for p in pages) == raw
    await grant(s)
    assert (await start(s, b.book_id)).created


@pytest.mark.parametrize("change,code", [("regrant","consent_required"), ("delete","not_found"),
                                          ("timeout","generation_timeout"), ("expire","session_expired")])
async def test_stale_writers(world, change, code):
    entered, resume = asyncio.Event(), asyncio.Event()

    async def delayed(*args):
        entered.set()
        await resume.wait()
        return await practice_generate(*args)

    configure(world, generate=delayed)
    s = await world.visitor()
    b = (await add(s)).book.book_id
    await grant(s)
    first = asyncio.create_task(start(s, b))
    await asyncio.wait_for(entered.wait(), 2)
    with refuses("in_progress"):
        await start(s, b, "other")
    if change == "regrant":
        await grant(s, False)
        await grant(s)
    elif change == "delete":
        await remove(s, b)
    elif change == "timeout":
        world.wait(seconds=31)
        with refuses("generation_timeout"):
            await start(s, b)
    else:
        world.wait(days=15)
    resume.set()
    with refuses(code):
        await first
    assert not world.rows("generated_questions")


async def test_swap_races_and_failed_replay(world):
    entered, resume = asyncio.Event(), asyncio.Event()
    calls = []

    async def delayed(segments, previous, seconds):
        calls.append(previous)
        if previous:
            entered.set()
            await resume.wait()
            raise TimeoutError
        return await practice_generate(segments, previous, seconds)

    configure(world, generate=delayed)
    s = await world.visitor()
    b = (await add(s)).book.book_id
    await grant(s)
    q = (await start(s, b)).challenge
    task = asyncio.create_task(swap(s, q))
    await asyncio.wait_for(entered.wait(), 2)
    with refuses("in_progress"):
        await s.look(q)
    with refuses("in_progress"):
        await s.answer(q)
    resume.set()
    with refuses("generation_timeout"):
        await task
    with refuses("generation_timeout"):
        await swap(s, q)
    assert len(calls) == 2 and (await s.open()).open_challenge.challenge_id == q.challenge_id


async def test_check_regrant_and_invalid_snapshot(world):
    async def checker(answer, seconds):
        await grant(s, False)
        await grant(s)
        return ChapterReply(ideas=[dict(idea_id=i.idea_id, status="covered") for i in answer.ideas])

    configure(world, private_check=checker)
    s = await world.visitor()
    b = (await add(s)).book.book_id
    await grant(s)
    q = (await start(s, b)).challenge
    with refuses("consent_required"):
        await s.answer(q)
    assert not world.rows("attempts")
    with transaction(world.path, write=True) as db:
        db.execute("UPDATE required_ideas SET criterion='changed' WHERE question_id!='seed-storage'")
    with refuses("unavailable"):
        await s.answer(q)


async def test_mock_transport_only(world, monkeypatch):
    calls = []

    def handle(request):
        payload = json.loads(request.content)
        calls.append(payload)
        if payload["model"] == "sarvam-105b":
            assert request.url.path == "/v2/chat/completions"
            data = json.loads(payload["messages"][1]["content"])
            assert set(data) == {"segments"} and payload["max_tokens"] == 1400
            content = dict(language="en", ideas=[
                dict(first_segment=n, last_segment=n, label=label, criterion=label,
                     quote=data["segments"][n - 1]["text"],
                     question=question, hint="What connects the parts?", hint_hi="दोनों हिस्सों में क्या संबंध है?")
                for n, (label, question) in enumerate([
                    ("water uptake", "What do roots do?"), ("water transport", "What do stems do?"),
                ], 1)])
        else:
            assert request.url.path == "/v2/systemone" and payload["model"] == "sarvam-prism"
            assert payload["state"]["question"] == "What do roots do? What do stems do?"
            assert set(payload["questions"]) == {"1", "2"}
            assert all(set(q["instructions"]) == {"task", "idea", "page"} for q in payload["questions"].values())
            assert [q["instructions"]["idea"] for q in payload["questions"].values()] == [
                "water uptake", "water transport"]
            return httpx.Response(200, json={"model": "sarvam-prism", "answers": {
                n: {"type": "choice", "choice": "contradicted"} for n in ("2", "1")}})
        return httpx.Response(200, json={"choices":[{"finish_reason":"stop","message":{
            "role":"assistant", "content":json.dumps(content)}}]})

    monkeypatch.setattr(httpx, "AsyncHTTPTransport", lambda retries: httpx.MockTransport(handle))
    monkeypatch.setenv("SARVAM_API_KEY", "fake-mock-only")
    monkeypatch.setenv("SMRITI_LIVE_CHECKS", "1")
    monkeypatch.setenv("SMRITI_SESSION_DAILY_REQUESTS", "2")
    configure(world, offline=False, check=ask_sarvam)
    s = await world.visitor()
    b = (await add(s)).book.book_id
    await grant(s)
    with refuses("unavailable"):
        await start(s, b)
    assert not calls and not world.rows("session_usage")
    monkeypatch.setenv("SMRITI_LIVE_CHAPTERS", "1")
    q = (await start(s, b, "again")).challenge
    grade = await s.answer(q, id="grade")
    assert grade.ideas[0].message == "This part doesn't match your page."
    assert grade == await s.answer(q, id="grade")
    with refuses("rate_limited"):
        await s.answer(q)
    assert len(calls) == 2 and world.rows("session_usage", "requests") == [(2,)]


@pytest.mark.parametrize("mutation", ["delete", "withdraw", "speech"])
async def test_private_playback_cannot_outlive_permission_or_book(world, monkeypatch, mutation):
    from backend.app.services.recordings import wav

    configure(world)
    s = await world.visitor()
    await s.allow(True, True)
    book = (await add(s)).book.book_id
    await grant(s)
    q = (await start(s, book)).challenge
    result = await s.answer(q, text="Roots absorb water.")
    voice = configure(world, offline=False).speech
    calls = []

    class Fake:
        async def synthesize(self, text, language, seconds):
            calls.append(text)
            if len(calls) > 1:
                if mutation == "delete":
                    await remove(s, book)
                elif mutation == "withdraw":
                    await grant(s, False)
                    await grant(s)
                else:
                    await s.allow(True, False)
                    await s.allow(True, True)
            return wav(bytes([0, 4, 0, 252])*8000)

    voice._voice = Fake()
    monkeypatch.setenv("SMRITI_LIVE_SPEECH", "1")
    monkeypatch.setenv("SMRITI_LIVE_CHAPTERS", "0")
    with refuses("unavailable"):
        await voice.synthesize(await s._context("disabled"), result.attempt_id)
    assert not calls
    monkeypatch.setenv("SMRITI_LIVE_CHAPTERS", "1")
    first = await voice.synthesize(await s._context("play1"), result.attempt_id)
    assert await voice.synthesize(await s._context("play1"), result.attempt_id) == first
    with refuses("not_found" if mutation == "delete" else "consent_required"):
        await voice.synthesize(await s._context("play2"), result.attempt_id)
    assert len(calls) == 2 and "Roots" not in calls[0] and "Stems" not in calls[0]
    assert not voice._store._voice_replies
    if mutation == "delete":
        assert not world.rows("voice_requests")


async def test_uncertain_due_resumes_without_clearing_source(world):
    async def checker(answer, seconds):
        status = "uncertain" if answer.answer == "unsure" else "missing"
        return ChapterReply(ideas=[dict(idea_id=i.idea_id, status=status) for i in answer.ideas])

    configure(world, private_check=checker)
    s = await world.visitor()
    book = (await add(s)).book.book_id
    await grant(s)
    q = (await start(s, book)).challenge
    await s.look(q)
    due = (await s.answer(q)).next_review_at
    world.wait(minutes=11)
    assert (await s.answer(q, text="unsure")).next_review_at == due
    reopened = await start(s, book, "review", q.challenge_id)
    assert not reopened.created and reopened.challenge.source_viewed
    assert reopened.challenge.challenge_id == q.challenge_id


def mock_writer(sent, **changes):
    def respond(request):
        payload = json.loads(request.content)
        sent.append(json.loads(payload["messages"][1]["content"]))
        later = dict(first_segment=2, last_segment=2, criterion="Water reaches leaves.",
                     question="Where does it go?", label="Water transport", hint="Consider its destination.", hint_hi="मंज़िल पर ध्यान दें।")
        earlier = dict(first_segment=1, last_segment=1, criterion="Roots absorb water.",
                       question="How does water enter?", label="Water intake", hint="Think below ground.", hint_hi="ज़मीन के नीचे सोचिए।")
        earlier.update(changes)
        earlier.setdefault("quote", earlier["criterion"])
        later["quote"] = later["criterion"]
        content = json.dumps({"ideas": [later, earlier], "language": "en"})
        message = {"role": "assistant", "content": content}
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": message}]})

    async def generate(segments, previous, seconds):
        return await generate_question(segments, previous, seconds, api_key=SecretStr("fake-provider-key"),
                                       transport=httpx.MockTransport(respond))
    return generate


async def test_reverse_reply_saved_in_page_order_and_repeated_replacement_refused(world, caplog):
    sent = []
    configure(world, generate=mock_writer(sent))
    s = await world.visitor()
    book = (await add(s, text="Roots absorb water. Water reaches leaves.")).book.book_id
    await grant(s)
    q = (await start(s, book)).challenge
    assert q.question == "How does water enter? Where does it go?"
    details = json.loads(world.rows("generated_questions", "details")[0][0])
    assert details["question"] == q.question
    assert [i["first_segment"] for i in details["ideas"]] == [1, 2]
    assert all("question" not in i and "quote" not in i for i in details["ideas"])
    assert "previous_question" not in sent[0]
    with refuses("no_question"):
        await swap(s, q)
    assert len(sent) == 2 and sent[1]["previous_question"] == q.question
    assert caplog.messages == ["repeated_question"]
    assert (await start(s, book, "resume")).challenge == q
    grade = await s.answer(q, text="Roots absorb water. Water reaches leaves.")
    assert [i.evidence.excerpt for i in grade.ideas] == ["Roots absorb water.", "Water reaches leaves."]


@pytest.mark.parametrize("change,text,rule", [
    ({"last_segment": 2, "criterion": "Roots collect minerals."},
     "Roots absorb water. Water reaches leaves.", "invalid_segment_range"),
    ({"criterion": "Fresh water reaches leaves."},
     "Roots absorb water. Fresh water reaches leaves.", "invalid_segment_range"),
    ({"question": " WHERE does IT go!", "quote": "private quote"}, "Roots absorb water. Water reaches leaves.", "repeated_question"),
    ({"question": "Water reaches leaves?"}, "Roots absorb water. Water reaches leaves.", "evidence_leaked"),
    ({"hint_hi": "सोचिए Water reaches leaves."}, "Roots absorb water. Water reaches leaves.", "evidence_leaked"),
    ({"hint": "Water reaches leaves."}, "Roots absorb water. Water reaches leaves.", "evidence_leaked"),
    ({"criterion": "Water reaches leaves."}, "Roots absorb water. Water reaches leaves.", "repeated_criterion"),
    ({"extra": "private-model-output"}, "Roots absorb water. Water reaches leaves.", "invalid_shape"),
    ({}, "Short. Water reaches leaves.", "insufficient_evidence"),
    ({}, "Roots absorb water. Water reaches leaves. Roots absorb water.", "invalid_evidence"),
])
async def test_rejection_logs_only_rule_and_never_redispatches(world, caplog, change, text, rule):
    sent = []
    configure(world, generate=mock_writer(sent, **change))
    s = await world.visitor()
    book = (await add(s, text=text, title="Private title")).book.book_id
    await grant(s)
    for _ in range(2):
        with refuses("no_question"):
            await start(s, book, "private-request-id")
    assert len(sent) == 1 and not world.rows("generated_questions")
    record, = caplog.records
    assert record.name == "smriti.generation" and record.msg == rule
    assert not record.args and not record.exc_info and not record.stack_info


async def test_dispatched_invalid_output_stays_failed_across_restart(world, caplog):
    calls = []

    async def bad(*args):
        calls.append(1)
        return {"unexpected": True}

    s = await world.visitor()
    for index in range(2):
        configure(world, generate=bad)
        if not index:
            b = (await add(s)).book.book_id
            await grant(s)
        with refuses("no_question"):
            await start(s, b)
    assert calls == [1]
    assert caplog.messages == ["invalid_shape"]
    configure(world)
    assert (await start(s, b, "corrected")).created


async def test_first_use_survives_predispatch_failure(world):
    configure(world)
    s = await world.visitor()
    book = (await add(s)).book.book_id
    other = (await add(s, "same-title")).book.book_id
    expiry = await s.expires_at()
    world.wait(hours=1)
    with refuses("consent_required"):
        await start(s, book, "bound")
    with refuses("request_conflict"):
        await start(s, other, "bound")
    assert await s.expires_at() == expiry
    await grant(s)
    assert (await start(s, book, "bound")).created
    await grant(s, False, "withdraw")
    await grant(s)
    with refuses("request_conflict"):
        await grant(s, False, "withdraw")
    assert (await library(s)).chapter_processing is True


@pytest.mark.parametrize("headings,facts", [
    ("The World of Plants\n\nWater in Plants", "Roots absorb water. Stems carry water."),
    ("पौधों की दुनिया\n\nजल का परिवहन", "जड़ें पानी सोखती हैं। तना पानी पहुँचाता है।"),
    ("Chapter 1\n\nPlant parts", "- Roots absorb water\n- Stems carry water"),
    ("1. Land and sea", "Oceans cover most of Earth. Continents form large land masses."),
    ("1. Land and sea", "Oceans cover most of Earth\n\nContinents form large land masses"),
    ("1.1 Land and sea", "Oceans contain salt. Continents form large land masses."),
    ("२) जल का परिवहन", "जड़ें पानी सोखती हैं। तना पानी पहुँचाता है।"),
])
async def test_practice_grades_facts_after_headings(world, headings, facts):
    configure(world)
    s = await world.visitor()
    text = headings + "\n\n" + facts
    book = (await add(s, text=text)).book.book_id
    await grant(s)
    question = (await start(s, book)).challenge
    grade = await s.answer(question, text=facts)
    assert grade.result == "complete"
    assert [i.evidence.excerpt for i in grade.ideas] == [p.strip() for p in split_pages(facts)[0]]
    assert (await s.read(1, book=book)).text == text


@pytest.mark.parametrize("title,first,second", [
    ("1. Land and sea", "Oceans contain salt.", "Continents form large land masses."),
    ("1.1 Land and sea", "Oceans contain salt.", "Continents form large land masses."),
    ("12.3.10 Land and sea", "Oceans contain salt.", "Continents form large land masses."),
    ("१.२ जल का परिवहन", "जड़ें पानी सोखती हैं।", "तना पानी पहुँचाता है।"),
    ("१. पौधों में जल का परिवहन", "जड़ें पानी सोखती हैं।", "तना पानी पहुँचाता है।"),
])
async def test_practice_heading_sharing_a_segment(world, title, first, second):
    configure(world)
    s = await world.visitor()
    text = f"{title}\r\n{first} {second}"
    segments = split_pages(text)[0]
    generated = await practice_generate(segments, None, 1)
    assert [idea.criterion for idea in generated.ideas] == [first, second]
    book = (await add(s, text=text)).book.book_id
    await grant(s)
    question = (await start(s, book)).challenge
    grade = await s.answer(question, text=title)
    assert grade.ideas[0].status == "missing"
    grade = await s.answer(question, text=f"{first} {second}")
    assert grade.result == "complete"
    assert [i.evidence.excerpt for i in grade.ideas] == [f"{title}\r\n{first}", second]
    assert (await s.read(1, book=book)).text == text


async def test_practice_nested_heading_with_single_newline():
    page = "1.1 Land and sea\nOceans contain salt. Continents form large land masses."
    generated = await practice_generate(split_pages(page)[0], None, 1)
    assert [idea.criterion for idea in generated.ideas] == [
        "Oceans contain salt.", "Continents form large land masses.",
    ]


@pytest.mark.parametrize("text", [
    "2.5 litres of water\nare needed daily. Plants absorb water.",
    "2.5 litres remain. Plants absorb water.",
    "2.5 litres remain\n\nPlants absorb water",
    "1.1 Roots absorb water\n\n1.2 Stems carry water\n\n1.3 Leaves produce food",
    "1.1 Roots absorb water\n1.2 Stems carry water. Leaves produce food.",
])
async def test_practice_preserves_decimals_and_nested_list_items(text):
    parts = split_pages(text)[0]
    generated = await practice_generate(parts, None, 1)
    assert [i.criterion for i in generated.ideas] == [" ".join(p.split()) for p in parts[:2]]


async def test_practice_preserves_numbered_list_and_wrapped_prose():
    notes = split_pages("1. Roots absorb water\n2. Stems carry water\n3. Leaves produce food")[0]
    generated = await practice_generate(notes, None, 1)
    assert [i.criterion for i in generated.ideas] == [note.strip() for note in notes[:2]]
    wrapped = ("Roots absorb\nwater. ", "Stems carry water.")
    generated = await practice_generate(wrapped, None, 1)
    assert generated.ideas[0].criterion == "Roots absorb water."


async def test_practice_keeps_unpunctuated_notes():
    notes = ("Roots absorb water\n\n", "Stems carry water")
    generated = await practice_generate(notes, None, 1)
    assert [i.criterion for i in generated.ideas] == [note.strip() for note in notes]


async def test_import_crossing_capacity_rolls_back_and_can_retry(world, monkeypatch):
    configure(world)
    s = await world.visitor()
    expiry = await s.expires_at()
    world.wait(hours=1)
    text = "Roots absorb water. " * 5000
    with transaction(world.path) as db:
        used = books.stored_bytes(SimpleNamespace(db=db))
    with monkeypatch.context() as patch:
        patch.setattr(books, "MOST_STORED", used + 16384)
        for _ in range(2):
            with refuses("unavailable"):
                await add(s, text=text)
        assert await s.expires_at() == expiry
        assert world.rows("books", "book_id") == [("seed",)]
        assert not world.rows("private_books") and not world.rows("last_used")
        with refuses("request_conflict"):
            await add(s, text="Changed")
    assert (await add(s, text=text)).created
    assert not (await add(s, text=text)).created


async def test_low_disk_space_still_allows_replay(world, monkeypatch):
    configure(world)
    s = await world.visitor()
    original = await add(s)
    monkeypatch.setattr(books, "disk_usage", lambda path: SimpleNamespace(free=1))
    with refuses("unavailable"):
        await add(s, "next")
    assert (await add(s)).book == original.book


async def test_disk_space_drops_during_import(world, monkeypatch):
    configure(world)
    s = await world.visitor()
    free = iter([books.MIN_FREE * 2, books.MIN_FREE - 1])
    monkeypatch.setattr(books, "disk_usage", lambda path: SimpleNamespace(free=next(free)))
    with refuses("unavailable"):
        await add(s)
    assert not world.rows("private_books")


async def test_a_full_disk_refuses_new_books_until_one_is_deleted(world, monkeypatch):
    configure(world)
    s, other = await world.visitor(), await world.visitor()
    big = (await add(s, "big", text="Roots absorb water. " * 5_000)).book
    with transaction(world.path) as db:
        full = books.stored_bytes(SimpleNamespace(db=db))
    monkeypatch.setattr(books, "MOST_STORED", full)
    with refuses("unavailable"):
        await add(other)
    # What is already there still works, also when a lost reply is asked for again.
    assert not (await add(s, "big", text="Roots absorb water. " * 5_000)).created
    assert (await s.read(1, book=big.book_id)).text
    await remove(s, big.book_id)
    assert (await add(other, "again")).created


@pytest.mark.parametrize("legacy", [False, True])
async def test_hindi_feedback_from_saved_question_and_english_replay(world, monkeypatch, legacy):
    from backend.app.intelligence.generation import Generation

    sent = []
    configure(world, generate=mock_writer(sent))
    s = await world.visitor()
    book = (await add(s, text="Roots absorb water. Water reaches leaves.")).book.book_id
    await grant(s)
    # Persist and sign an actual pre-v0.7 JSON shape without bypassing the binding check.
    with monkeypatch.context() as patch:
        if legacy:
            dump = Generation.model_dump_json
            patch.setattr(Generation, "model_dump_json", lambda obj: dump(
                obj, exclude={"ideas": {"__all__": {"hint_hi"}}}))
        q = (await start(s, book)).challenge
    args = dict(text="मुझे याद नहीं है।", id="first", language="en")
    old = await s.answer(q, **args)
    assert old.language == "en" and old.hint == "Think below ground."
    grade = await s.answer(q, text=args["text"], language="hi", id="second")
    assert grade.language == "hi" and grade.ideas[0].message == "यह बात आपके जवाब में नहीं है।"
    assert grade.hint == ("सवाल का जो हिस्सा छूट गया है, उसके बारे में फिर से सोचिए।"
                          if legacy else "ज़मीन के नीचे सोचिए।")
    assert grade.ideas[0].evidence == old.ideas[0].evidence
    assert old == await s.answer(q, **args)
    assert grade == await s.answer(q, text=args["text"], language="hi", id="second")
    with refuses("request_conflict"):
        await s.answer(q, text=args["text"], language="hi", id="first")
    assert len(sent) == 1 and len(world.rows("attempts")) == 2


async def test_hindi_page_practice_uses_answer_language_and_preserves_source(world):
    configure(world)
    s = await world.visitor()
    text = "पौधे जड़ों से पानी लेते हैं। तने पानी को पत्तियों तक पहुँचाते हैं।"
    book = (await add(s, text=text)).book.book_id
    await grant(s)
    q = (await start(s, book)).challenge
    english = await s.answer(q, text="I forgot.")
    assert english.language == "en" and english.hint.startswith("Think back")
    hindi = await s.answer(q, text="मैं भूल गया।", language="hi")
    assert hindi.language == "hi" and hindi.hint.startswith("सवाल का")
    assert hindi.ideas[0].evidence.excerpt in text
    full = await s.answer(q, text=text, language="hi")
    assert full.result == "complete" and full.hint is None
    assert all(i.message == "आपने यह बात सही बताई।" for i in full.ideas)


async def test_private_hindi_second_hint_and_clarification(world):
    statuses = ("covered", "contradicted")

    async def judge(answer, seconds):
        assert answer.feedback_language == "hi"
        return ChapterReply(ideas=[dict(idea_id=i.idea_id, status=status)
                                   for i, status in zip(answer.ideas, statuses)])

    configure(world, generate=mock_writer([]), private_check=judge)
    s = await world.visitor()
    book = (await add(s, text="Roots absorb water. Water reaches leaves.")).book.book_id
    await grant(s)
    q = (await start(s, book)).challenge
    partial = await s.answer(q, text="जड़ें पानी लेती हैं।", language="hi")
    assert partial.hint == "मंज़िल पर ध्यान दें।"
    assert [i.message for i in partial.ideas] == [
        "आपने यह बात सही बताई।", "यह बात आपके पेज से मेल नहीं खाती।"]
    statuses = ("missing", "uncertain")
    unclear = await s.answer(q, text="शायद ऐसा हो।", language="hi")
    assert unclear.result == "uncertain" and unclear.ideas[1].message == "यह बात साफ़ नहीं है।"
    assert unclear.hint == "क्या आप इस हिस्से को दूसरे शब्दों में समझा सकते हैं?"
