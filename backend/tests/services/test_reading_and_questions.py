"""Pages, saved places, and which question a student gets."""
import json
from datetime import timedelta
from pathlib import Path

import pytest

from backend.app.database.sample_book import add_sample_book
from backend.app.database.sqlite import transaction
from backend.app.intelligence.prompts import marking_request
from backend.app.schemas.assessment import IDEA_ORDER, SeedAnswer
from backend.tests.services.conftest import COMPLETE, PARTIAL, UNCERTAIN, refuses

pytestmark = pytest.mark.asyncio
FIXTURES = Path(__file__).parents[3] / "contracts" / "fixtures" / "v0.3"
SOON = timedelta(minutes=10)


async def test_the_sample_book_matches_the_approved_pages(world):
    student = await world.visitor()
    for page, name in [(1, "sample-page-one"), (2, "sample-page")]:
        approved = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))["response"]
        assert (await student.read(page)).model_dump() == approved


async def test_the_sample_question_matches_what_is_sent_for_checking(world):
    sent = marking_request(SeedAnswer(answer="x"))
    assert world.rows("questions", "question") == [(sent["state"]["question"],)]
    assert world.rows("required_ideas", "idea_id, criterion, excerpt") == [
        (key, item["instructions"]["idea"], item["instructions"]["page"])
        for key, item in zip(IDEA_ORDER, sent["questions"].values(), strict=True)
    ]


async def test_adding_the_book_again_changes_nothing(world):
    before = world.rows("pages")
    add_sample_book(world.path)
    assert world.rows("pages") == before and len(world.rows("books")) == 1


@pytest.mark.parametrize("page", [0, -1, 3, 10**30])
async def test_a_page_outside_the_book_does_not_exist(world, page):
    student = await world.visitor()
    for action in [student.read(page), student.save_place(page), student.ask(page=page)]:
        with refuses("not_found"):
            await action
    with refuses("not_found"):
        await student.read(1, book="other")
    assert (await student.open()).bookmark is None


async def test_a_saved_place_can_move(world):
    student = await world.visitor()
    assert (await student.open()).bookmark is None
    for page in (1, 2, 1):
        assert (await student.save_place(page)).page == page
        assert (await student.open()).bookmark.page == page


async def test_a_page_without_a_question_cannot_be_asked_about(world):
    student = await world.visitor()
    with refuses("not_found"):
        await student.ask(page=1)


async def test_asking_twice_gives_the_same_question(world):
    student = await world.visitor()
    first, created = await student.ask()
    again, created_again = await student.ask()
    assert (created, created_again) == (True, False) and first == again
    assert first.source_viewed is False
    opened = (await student.open()).open_challenge
    assert opened.model_dump() == {**first.model_dump(), "book_id": "seed", "page": 2}


async def test_looking_in_the_book_is_remembered(world):
    student = await world.visitor()
    question, _ = await student.ask()
    await student.look(question)
    await student.look(question)
    assert (await student.ask())[0].source_viewed is True
    assert (await student.open()).open_challenge.source_viewed is True


async def test_a_finished_question_cannot_be_marked_later(world):
    student = await world.visitor()
    question, _ = await student.ask()
    await student.answer(question, COMPLETE)
    with refuses("challenge_closed"):
        await student.look(question)
    assert (await student.open()).open_challenge is None


async def test_a_broken_prepared_question_is_never_asked(world):
    with transaction(world.path, write=True) as db:
        db.execute("UPDATE required_ideas SET excerpt = 'Not in the page' WHERE idea_id = 'storage'")
    student = await world.visitor()
    with refuses("unavailable"):
        await student.ask()
    assert world.rows("challenges") == []


class TestReview:
    async def test_it_becomes_due_exactly_on_time(self, world):
        student = await world.visitor()
        question, _ = await student.ask()
        assert (await student.due()).model_dump() == {"due_reviews": (), "next_review_at": None}
        due_at = (await student.answer(question, COMPLETE)).next_review_at
        world.now = due_at - timedelta(microseconds=1)
        early = await student.due()
        assert (early.due_reviews, early.next_review_at) == ((), due_at)
        with refuses("review_not_due"):
            await student.ask(review_of=question.challenge_id)
        world.now = due_at
        summary = await student.due()
        assert [(item.challenge_id, item.page, item.due_at) for item in summary.due_reviews] == [
            (question.challenge_id, 2, due_at)
        ]
        opening = await student.open()
        assert (opening.due_reviews, opening.next_review_at) == (summary.due_reviews, due_at)

    async def test_it_starts_a_fresh_question_once(self, world):
        student = await world.visitor()
        question, _ = await student.ask()
        await student.look(question)
        await student.answer(question, COMPLETE)
        world.wait(minutes=10)
        review, created = await student.ask(review_of=question.challenge_id)
        assert created and review.challenge_id != question.challenge_id and not review.source_viewed
        again, created = await student.ask(review_of=question.challenge_id)
        assert (again, created) == (review, False)
        # It stays due until it is answered.
        assert (await student.due()).due_reviews[0].challenge_id == question.challenge_id
        await student.answer(review, COMPLETE)
        assert (await student.due()).due_reviews == ()
        with refuses("review_not_due"):
            await student.ask(review_of=question.challenge_id)

    async def test_an_older_review_cannot_come_back(self, world):
        student = await world.visitor()
        question, _ = await student.ask()
        await student.answer(question, COMPLETE)
        world.wait(days=1)
        review, _ = await student.ask(review_of=question.challenge_id)
        await student.answer(review, COMPLETE)
        world.wait(days=1)
        with refuses("review_not_due"):
            await student.ask(review_of=question.challenge_id)
        assert (await student.ask(review_of=review.challenge_id))[1]

    async def test_it_closes_a_partly_answered_question(self, world):
        student = await world.visitor()
        question, _ = await student.ask()
        await student.look(question)
        await student.answer(question, PARTIAL)
        world.wait(minutes=10)
        review, created = await student.ask(review_of=question.challenge_id)
        assert created and not review.source_viewed
        with refuses("challenge_closed"):
            await student.answer(question)

    async def test_an_unclear_answer_keeps_the_same_question(self, world):
        student = await world.visitor()
        question, _ = await student.ask()
        due_at = (await student.answer(question, PARTIAL)).next_review_at
        await student.look(question)
        assert (await student.answer(question, UNCERTAIN)).next_review_at == due_at
        world.wait(minutes=15)
        review, created = await student.ask(review_of=question.challenge_id)
        assert (review.challenge_id, review.source_viewed, created) == (question.challenge_id, True, False)
        assert (await student.answer(review, COMPLETE)).next_review_at == world.now + SOON

    async def test_practice_that_is_already_open_becomes_the_review(self, world):
        student = await world.visitor()
        question, _ = await student.ask()
        await student.answer(question, COMPLETE)
        practice, _ = await student.ask()
        await student.look(practice)
        world.wait(days=1)
        review, created = await student.ask(review_of=question.challenge_id)
        assert (review.challenge_id, review.source_viewed, created) == (practice.challenge_id, True, False)

    async def test_it_needs_a_graded_question(self, world):
        student = await world.visitor()
        question, _ = await student.ask()
        with refuses("review_not_due"):
            await student.ask(review_of=question.challenge_id)
        await student.answer(question, UNCERTAIN)
        world.wait(days=2)
        with refuses("review_not_due"):
            await student.ask(review_of=question.challenge_id)
        with refuses("not_found"):
            await student.ask(review_of="unknown")
