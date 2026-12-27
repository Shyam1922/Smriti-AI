"""An answer is checked once, saved whole or not at all, and never without permission."""
import asyncio
import sqlite3
from datetime import timedelta

import httpx
import pytest
import pytest_asyncio

from backend.app.core.errors import ServiceError
from backend.app.core.settings import ConfigurationError
from backend.app.database.sqlite import transaction
from backend.app.integrations.sarvam.assessment import AssessmentError
from backend.app.schemas.assessment import SeedAnswer
from backend.app.services.assessment import ask_sarvam, checking_is_off
from backend.tests.services.conftest import COMPLETE, PARTIAL, UNCERTAIN, refuses

pytestmark = pytest.mark.asyncio
SOON, TOMORROW = timedelta(minutes=10), timedelta(hours=24)


@pytest_asyncio.fixture
async def student(world):
    return await world.visitor()


@pytest_asyncio.fixture
async def question(student):
    return (await student.ask())[0]


async def test_feedback_has_every_part(world, student, question):
    feedback = await student.answer(question, PARTIAL, text="  Thandi जगह 🌱\n")
    assert world.checked == ["  Thandi जगह 🌱\n"]
    reply = feedback.model_dump()
    assert reply.pop("attempt_id") not in ("", None)
    assert reply == {
        "challenge_id": question.challenge_id,
        "language": "en",
        "result": "partial",
        "ideas": (
            {
                "idea_id": "storage",
                "status": "covered",
                "message": "You explained how storage slows ageing.",
                "evidence": {
                    "page": 2, "start": 0, "end": 52,
                    "excerpt": "A seed bank keeps seeds cool and dry to slow ageing.",
                },
            },
            {
                "idea_id": "germination",
                "status": "missing",
                "message": "Explain why staff also test the stored seeds.",
                "evidence": {
                    "page": 2, "start": 53, "end": 108,
                    "excerpt": "Staff periodically test whether the seeds still sprout.",
                },
            },
        ),
        "hint": "How do staff know the stored seeds are still usable?",
        "retry_allowed": True,
        "assessed_at": world.now,
        "next_review_at": world.now + SOON,
    }


@pytest.mark.parametrize(
    ("verdict", "looked", "wait"),
    [
        (COMPLETE, False, TOMORROW),
        (COMPLETE, True, SOON),
        (PARTIAL, False, SOON),
        (("contradicted", "covered"), False, SOON),
        (("missing", "missing"), True, SOON),
        (UNCERTAIN, False, None),
        (("uncertain", "missing"), True, None),
    ],
)
async def test_the_next_review(world, student, question, verdict, looked, wait):
    feedback = await student.answer(question, verdict, looked=looked)
    assert feedback.next_review_at == (wait and world.now + wait)
    assert (await student.due()).next_review_at == feedback.next_review_at
    assert ((await student.open()).open_challenge is None) == (verdict == COMPLETE)


async def test_help_counts_however_it_was_recorded(world, student, question):
    await student.look(question)
    assert (await student.answer(question, COMPLETE, looked=False)).next_review_at == world.now + SOON


async def test_help_sent_with_an_answer_is_remembered(world, student, question):
    await student.answer(question, PARTIAL, looked=True)
    assert (await student.open()).open_challenge.source_viewed
    assert (await student.answer(question, COMPLETE)).next_review_at == world.now + SOON


async def test_a_review_is_never_planned_after_the_session_ends(world, student):
    # This ID was used before, so the answer doesn't extend the session.
    await student.read(1, "used")
    ends = await student.expires_at()
    world.now = ends - timedelta(hours=1)
    question, _ = await student.ask(activity_id="used")
    assert (await student.answer(question, COMPLETE, id="used")).next_review_at == ends


class TestSameAnswerAgain:
    async def test_it_gets_the_same_feedback_even_later(self, world, student, question):
        first = await student.answer(question, COMPLETE, id="r1")
        world.wait(days=2)
        await student.allow(False)
        assert await student.answer(question, UNCERTAIN, id="r1") == first
        assert len(world.checked) == len(world.rows("attempts")) == 1

    @pytest.mark.parametrize("change", [{"text": "Changed"}, {"looked": True}, {"language": "fr"}])
    async def test_a_changed_one_needs_a_new_id(self, world, student, question, change):
        await student.answer(question, PARTIAL, id="r1")
        with refuses("request_conflict"):
            await student.answer(question, id="r1", **change)
        assert len(world.checked) == 1

    async def test_the_id_belongs_to_one_question(self, world, student, question):
        await student.answer(question, COMPLETE, id="r1")
        other, _ = await student.ask()
        with refuses("request_conflict"):
            await student.answer(other, id="r1")

    async def test_two_students_can_use_the_same_id(self, world, student, question):
        await student.answer(question, COMPLETE, id="r1")
        other = await world.visitor()
        theirs = (await other.ask())[0]
        assert (await other.answer(theirs, PARTIAL, id="r1")).result == "partial"

    async def test_sent_twice_at_once_it_is_checked_once(self, world, student, question):
        world.gate = asyncio.Event()
        first = asyncio.create_task(student.answer(question, COMPLETE, id="r1"))
        await world.being_checked()
        for id in ("r1", "r2"):
            with refuses("in_progress"):
                await student.answer(question, id=id)
        with refuses("in_progress"):
            await student.look(question)
        world.gate.set()
        feedback = await first
        assert await student.answer(question, id="r1") == feedback
        assert len(world.checked) == 1

    async def test_many_at_once_never_break_anything(self, world, student, question):
        world.verdict = COMPLETE
        results = await asyncio.gather(*(student.answer(question, id="r1") for _ in range(8)), return_exceptions=True)
        saved = [result for result in results if not isinstance(result, Exception)]
        assert saved and all(result == saved[0] for result in saved)
        assert {error.code for error in results if isinstance(error, Exception)} <= {"in_progress", "unavailable"}
        assert len(world.checked) == len(world.rows("attempts")) == len(world.rows("reviews")) == 1


class TestRefused:
    @pytest.mark.parametrize("text", ["", " \n\u2003", "a" * 10_001, "🌱" * 10_001])
    async def test_an_answer_with_a_wrong_length(self, world, student, question, text):
        with refuses("invalid_input"):
            await student.answer(question, text=text)
        assert world.checked == [] and world.rows("submissions") == []

    async def test_a_language_we_have_not_tested(self, world, student, question):
        with refuses("invalid_input"):
            await student.answer(question, language="fr")
        assert world.checked == []

    async def test_a_request_id_that_is_not_the_activity_id(self, world, student, question):
        ctx = await student._context("one")
        with refuses("invalid_input"):
            await world.services.assessment.submit_attempt(ctx, question.challenge_id, "two", "Hi", False, "en")

    async def test_a_finished_question(self, world, student, question):
        await student.answer(question, COMPLETE)
        with refuses("challenge_closed"):
            await student.answer(question)

    @pytest.mark.parametrize("answered", ["never", "no", "voice only", "withdrawn"])
    async def test_no_permission(self, world, answered):
        student = await world.visitor(allow=answered == "withdrawn")
        if answered != "never":
            await student.allow(False, speech=answered == "voice only")
        question, _ = await student.ask()
        with refuses("consent_required"):
            await student.answer(question, id="r1")
        assert world.checked == [] and world.rows("submissions") == []
        await student.allow(True)
        assert (await student.answer(question, id="r1")).result == "complete"


FAILURES = [
    (AssessmentError("assessment_timeout"), "assessment_timeout"),
    (AssessmentError("unavailable"), "unavailable"),
    (AssessmentError("rate_limited", 7), "rate_limited"),
    (ConfigurationError("no key"), "unavailable"),
]


@pytest.mark.parametrize(("failure", "code"), FAILURES)
async def test_a_failed_check_saves_no_grade_and_can_be_repeated(world, student, question, failure, code):
    due_at = (await student.answer(question, PARTIAL)).next_review_at
    ends = await student.expires_at()
    world.wait(minutes=1)
    with refuses(code) as refused:
        await student.answer(question, failure, id="r1")
    assert refused.error.retry_after == (7 if code == "rate_limited" else None)
    assert (await student.due()).next_review_at == due_at
    assert await student.expires_at() == ends and len(world.rows("attempts")) == 1
    with refuses("request_conflict"):
        await student.answer(question, COMPLETE, text="Another answer", id="r1")
    assert (await student.answer(question, COMPLETE, id="r1")).result == "complete"


async def test_an_unexpected_failure_also_frees_the_question(world, student, question):
    with pytest.raises(KeyError):
        await student.answer(question, KeyError("bug"), id="r1")
    assert (await student.answer(question, COMPLETE, id="r2")).result == "complete"


class TestWhileChecking:
    @pytest_asyncio.fixture
    async def answer(self, world, student, question):
        gate = world.gate = asyncio.Event()
        task = asyncio.create_task(student.answer(question, COMPLETE, id="r1"))
        await world.being_checked()
        yield task
        gate.set()
        await asyncio.gather(task, return_exceptions=True)

    async def test_deleting_leaves_nothing_behind(self, world, student, answer):
        await world.services.sessions.delete_session(student.token)
        world.gate.set()
        with refuses("session_expired"):
            await answer
        for table in ("sessions", "submissions", "attempts", "reviews", "challenges"):
            assert world.rows(table) == []

    async def test_withdrawing_permission_saves_no_grade(self, world, student, answer):
        await student.allow(False)
        world.gate.set()
        with refuses("consent_required"):
            await answer
        assert world.rows("attempts") == [] and world.rows("submissions", "state") == [("failed",)]

    async def test_a_session_that_ends_saves_no_grade(self, world, student, answer):
        world.now = await student.expires_at()
        world.gate.set()
        with refuses("session_expired"):
            await answer
        assert world.rows("attempts") == []

    async def test_a_check_that_took_too_long_loses_its_place(self, world, student, question, answer):
        world.wait(seconds=30)
        old, world.gate = world.gate, None
        newer = await student.answer(question, PARTIAL, id="r1")
        old.set()
        with refuses("assessment_timeout"):
            await answer
        assert len(world.rows("attempts")) == 1
        assert await student.answer(question, id="r1") == newer

    async def test_an_abandoned_check_does_not_block_the_book(self, world, student, question, answer):
        world.wait(seconds=30)
        assert (await student.look(question)).source_viewed

    async def test_a_review_cannot_close_the_question(self, world, student, question):
        await student.answer(question, PARTIAL)
        world.wait(minutes=10)
        world.gate = asyncio.Event()
        task = asyncio.create_task(student.answer(question, COMPLETE))
        await world.being_checked(2)
        with refuses("in_progress"):
            await student.ask(review_of=question.challenge_id)
        world.gate.set()
        assert (await task).result == "complete"


async def test_permission_is_read_again_just_before_sending(world, student, question, monkeypatch):
    service = world.services.assessment
    claim = service._claim

    def claim_then_withdraw(visit, *args):
        saved = claim(visit, *args)
        visit.db.execute("UPDATE sessions SET text_assessment = 0")
        return saved

    monkeypatch.setattr(service, "_claim", claim_then_withdraw)
    with refuses("consent_required"):
        await student.answer(question)
    assert world.checked == []


async def test_a_grade_without_a_certain_place_is_still_saved(world, student, question):
    with transaction(world.path, write=True) as db:
        db.execute("UPDATE required_ideas SET excerpt = 'Changed' WHERE idea_id = 'germination'")
    feedback = await student.answer(question, PARTIAL)
    assert [idea.evidence is None for idea in feedback.ideas] == [False, True]
    assert feedback.next_review_at == world.now + SOON


async def test_a_judgment_of_other_ideas_is_not_a_grade(world, student, question):
    with transaction(world.path, write=True) as db:
        db.execute("UPDATE required_ideas SET idea_id = 'other' WHERE idea_id = 'germination'")
    with refuses("unavailable"):
        await student.answer(question, COMPLETE)
    assert world.rows("attempts") == [] and world.rows("submissions", "state") == [("failed",)]


async def test_a_busy_database_asks_the_student_to_try_again(world, student, question):
    db = sqlite3.connect(world.path, autocommit=True)
    db.execute("BEGIN IMMEDIATE")
    try:
        with refuses("unavailable"):
            await student.answer(question)
    finally:
        db.close()
    assert (await student.answer(question)).result == "complete"


class TestSarvam:
    """The real checker's wiring, with the network replaced. Nothing is sent."""

    async def test_it_sends_one_request_with_the_key(self, monkeypatch):
        requests = []

        def reply(request):
            requests.append(request)
            return httpx.Response(429, headers={"Retry-After": "9"})

        def transport(retries):
            assert retries == 0
            return httpx.MockTransport(reply)

        monkeypatch.setenv("SARVAM_API_KEY", "made-up-key")
        monkeypatch.setattr(httpx, "AsyncHTTPTransport", transport)
        with pytest.raises(AssessmentError) as failed:
            await ask_sarvam(SeedAnswer(answer="Cold"), 5)
        assert (failed.value.code, failed.value.retry_after) == ("rate_limited", 9)
        assert [request.headers["api-subscription-key"] for request in requests] == ["made-up-key"]

    async def test_without_a_key_nothing_is_sent(self, monkeypatch):
        monkeypatch.delenv("SARVAM_API_KEY", raising=False)
        monkeypatch.setattr(httpx, "AsyncHTTPTransport", lambda retries: pytest.fail("opened a connection"))
        with pytest.raises(ConfigurationError):
            await ask_sarvam(SeedAnswer(answer="Cold"), 5)

    async def test_it_can_be_switched_off(self):
        with pytest.raises(ServiceError, match="unavailable"):
            await checking_is_off(SeedAnswer(answer="Cold"), 5)


async def test_hindi_sample_first_hint_and_uncertainty(student, question):
    grade = await student.answer(question, ("contradicted", "missing"), language="hi")
    assert grade.hint == "बीज रखे रहने के दौरान उनमें क्या बदलाव आ सकता है?"
    assert grade.ideas[0].message == "यह बात आपके पेज से मेल नहीं खाती।"
    unclear = await student.answer(question, ("missing", "uncertain"), language="hi")
    assert unclear.ideas[1].message == "यह बात साफ़ नहीं है।"
    assert unclear.hint == "क्या आप इस हिस्से को दूसरे शब्दों में समझा सकते हैं?"
