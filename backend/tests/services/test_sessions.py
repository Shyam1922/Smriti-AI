"""Guest sessions last 14 days after the last real action, then everything goes."""
from datetime import timedelta

import pytest

from backend.app.schemas.records import Consent
from backend.tests.services.conftest import COMPLETE, PARTIAL, Student, refuses

pytestmark = pytest.mark.asyncio
FORTNIGHT = timedelta(days=14)
PRIVATE = ["sessions", "activity_ids", "bookmarks", "challenges", "submissions", "attempts", "reviews"]


async def test_a_new_session_has_no_answer_about_permission(world):
    grant = await world.services.sessions.start(None)
    assert grant.created and grant.session.expires_at == world.now + FORTNIGHT
    assert grant.session.consent is None and grant.session.feedback_languages == (
        "en", "hi", "bn", "gu", "kn", "ml", "mr", "or", "pa", "ta", "te"
    )
    assert grant.token not in repr(grant)


async def test_coming_back_keeps_the_session_without_extending_it(world):
    student = await world.visitor(allow=False)
    await student.allow(True, speech=False)
    ends = await student.expires_at()
    world.wait(days=3)
    grant = await world.services.sessions.start(student.token)
    assert (grant.created, grant.token) == (False, student.token)
    assert grant.session.expires_at == ends
    assert grant.session.consent == Consent(text_assessment=True, speech=False)


@pytest.mark.parametrize("cookie", [None, "", "unknown", "é\x00", "x" * 5000])
async def test_a_strange_cookie_gets_a_new_session(world, cookie):
    grant = await world.services.sessions.start(cookie)
    assert grant.created and grant.token != cookie and len(grant.token) > 40
    with refuses("session_expired"):
        await world.services.sessions.resolve(cookie, None)


async def test_the_token_itself_is_never_stored(world):
    student = await world.visitor()
    assert student.token.encode() not in world.path.read_bytes()


async def test_each_real_action_extends_the_session_once(world):
    student = await world.visitor(allow=False)
    question, _ = await student.ask()
    actions = [
        lambda: student.read(1, "read"),
        lambda: student.allow(True),
        lambda: student.save_place(2),
        lambda: student.ask(),
        lambda: student.look(question),
        lambda: student.answer(question, PARTIAL),
    ]
    for action in actions:
        world.wait(hours=1)
        await action()
        assert await student.expires_at() == world.now + FORTNIGHT


async def test_nothing_else_extends_it(world):
    student = await world.visitor()
    question, _ = await student.ask()
    await student.read(1, "turn")
    await student.look(question)
    await student.answer(question, COMPLETE, id="r1")
    ends = await student.expires_at()
    world.wait(hours=1)
    await student.open()
    await student.due()
    await student.read(1)
    await student.read(2, "turn")
    await student.look(question)
    await student.answer(question, id="r1")
    with refuses("not_found"):
        await student.read(3, "missing-page")
    with refuses("challenge_closed"):
        await student.answer(question, id="r2")
    assert await student.expires_at() == ends
    # An action that failed can still count when it works.
    await student.read(1, "missing-page")
    assert await student.expires_at() == world.now + FORTNIGHT


async def test_the_renewed_end_comes_back_for_the_cookie(world):
    student = await world.visitor()
    ctx = await student._context("turn")
    world.wait(hours=1)
    await world.services.reading.read_page(ctx, "seed", 1)
    assert ctx.expires_at == world.now + FORTNIGHT


async def test_a_session_ends_exactly_on_time(world):
    student = await world.visitor()
    world.now = await student.expires_at() - timedelta(microseconds=1)
    await student.open()
    ctx = await student._context("late")
    world.wait(microseconds=1)
    with refuses("session_expired"):
        await student.open()
    with refuses("session_expired"):
        await world.services.reading.read_page(ctx, "seed", 1)
    assert (await world.services.sessions.start(student.token)).created


async def fill(student):
    question, _ = await student.ask()
    await student.save_place(2)
    await student.answer(question, PARTIAL, text="my very private answer")
    await student.answer(question, COMPLETE)
    student.world.wait(days=1)
    await student.ask(review_of=question.challenge_id)


@pytest.mark.parametrize("how", ["asked", "expired"])
async def test_deleting_removes_everything_of_one_student(world, how):
    leaving = await world.visitor()
    await fill(leaving)
    assert b"my very private answer" in world.path.read_bytes()
    world.wait(days=1)
    staying = await world.visitor()
    await staying.save_place(1)
    if how == "asked":
        await world.services.sessions.delete_session(leaving.token)
    else:
        world.now = await leaving.expires_at()
        await world.services.sessions.delete_expired()
    assert b"my very private answer" not in world.path.read_bytes()
    left = {table: len(world.rows(table)) for table in PRIVATE}
    assert left == dict.fromkeys(PRIVATE, 0) | {"sessions": 1, "bookmarks": 1, "activity_ids": 2}
    assert (await staying.open()).bookmark.page == 1
    assert len(world.rows("pages")) == 2
    with refuses("session_expired"):
        await leaving.open()


async def test_deleting_again_or_nothing_is_fine(world):
    student = await world.visitor()
    for token in [student.token, student.token, None, "", "unknown"]:
        await world.services.sessions.delete_session(token)
    assert world.rows("sessions") == []


async def test_students_never_see_each_other(world):
    first, second = await world.visitor(), await world.visitor()
    question, _ = await first.ask()
    await first.save_place(2)
    await first.answer(question, PARTIAL)
    world.wait(minutes=10)
    for action in [second.look(question), second.answer(question), second.ask(review_of=question.challenge_id)]:
        with refuses("not_found"):
            await action
    opening = (await second.open()).model_dump()
    assert (opening["bookmark"], opening["open_challenge"]) == (None, None)
    assert (opening["due_reviews"], opening["next_review_at"]) == ((), None)
    assert (await Student(world, first.token).open()).open_challenge.challenge_id == question.challenge_id
