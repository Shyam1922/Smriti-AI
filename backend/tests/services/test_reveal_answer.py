"""v0.11 answer reveals on isolated databases with local services only."""
import asyncio
from datetime import timedelta

import httpx
import pytest

from backend.app.database.sqlite import transaction
from backend.tests.services.conftest import COMPLETE, PARTIAL, refuses
from backend.tests.services.test_private_books import TEXT, add, configure, grant, library, remove, start, swap

pytestmark = pytest.mark.asyncio


async def reveal(s, q, key="reveal"):
    return await s.world.services.challenges.reveal_answer(await s._context(key), q.challenge_id)


def learning_state(world):
    return [world.rows(t) for t in ("submissions", "attempts", "reviews", "session_usage", "app_usage")]


async def test_sample_without_consent_replay_and_later_correct_answer(world):
    s = await world.visitor(allow=False)
    q, _ = await s.ask()
    world.wait(days=1)
    before = learning_state(world)
    answer, duplicate = await asyncio.gather(reveal(s, q), reveal(s, q))
    assert answer == duplicate and answer.challenge_id == q.challenge_id
    assert set(answer.model_dump()) == {"challenge_id", "ideas"}
    assert [(i.idea_id, i.answer) for i in answer.ideas] == [
        ("storage", "Storage slows ageing or keeps seeds usable longer."),
        ("germination", "Tests check whether seeds can still grow."),
    ]
    page = await s.read(2)
    for idea in answer.ideas:
        assert set(idea.model_dump()) == {"idea_id", "answer", "evidence"}
        e = idea.evidence
        assert e.page == 2 and page.text[e.start:e.end] == e.excerpt
    expires = await s.expires_at()
    assert expires == world.now + timedelta(days=14)
    world.wait(hours=1)
    assert await reveal(s, q) == answer and await s.expires_at() == expires
    assert learning_state(world) == before and not world.checked
    opening = await s.open()
    assert opening.open_challenge.source_viewed and opening.open_challenge.challenge_id == q.challenge_id
    books = await library(s)
    assert books.books[0].missed == 0
    for record in (q, opening, books):
        assert all(i.answer not in record.model_dump_json() for i in answer.ideas)
    await s.allow(True)
    grade = await s.answer(q, COMPLETE)
    assert grade.next_review_at == world.now + timedelta(minutes=10)
    assert [i.evidence for i in grade.ideas] == [i.evidence for i in answer.ideas]
    assert all(i.answer not in grade.model_dump_json() for i in answer.ideas)


async def test_own_book_practice_without_permissions_and_after_replacement(world):
    configure(world)
    s = await world.visitor(allow=False)
    book = (await add(s)).book.book_id
    await grant(s)
    q = (await start(s, book)).challenge
    await grant(s, False)
    before = learning_state(world)
    answer = await reveal(s, q)
    expected = world.rows("required_ideas WHERE question_id != 'seed-storage' ORDER BY start_offset",
                          "idea_id, criterion, excerpt")
    assert [(i.idea_id, i.answer, i.evidence.excerpt) for i in answer.ideas] == expected
    assert learning_state(world) == before and not world.checked
    assert q.challenge_id in (await library(s)).replaceable_ids
    await grant(s)
    new = (await swap(s, q)).challenge
    assert new.source_viewed
    assert await reveal(s, q) == await reveal(s, q, "retired") == answer
    with refuses("request_conflict"):
        await reveal(s, new)
    await remove(s, book)
    with refuses("not_found"):
        await reveal(s, q)


async def test_closed_question_does_not_change_a_grade_or_renew(world):
    s = await world.visitor()
    q, _ = await s.ask()
    grade = await s.answer(q, COMPLETE)
    assert grade.next_review_at == world.now + timedelta(days=1)
    before = learning_state(world), world.rows("challenges"), await s.expires_at()
    world.wait(hours=1)
    assert await reveal(s, q) == await reveal(s, q, "again")
    assert before == (learning_state(world), world.rows("challenges"), await s.expires_at())


async def test_reveal_preserves_existing_missed_idea_and_due_date(world):
    s = await world.visitor()
    q, _ = await s.ask()
    await s.answer(q, PARTIAL)
    before = learning_state(world)
    await reveal(s, q)
    assert learning_state(world) == before
    assert (await library(s)).books[0].missed == 1


async def test_real_route_and_service_share_the_same_replay(world):
    from backend.app.api.requests import COOKIE
    from backend.app.main import create_app

    configure(world)
    s = await world.visitor(allow=False)
    q, _ = await s.ask()
    origin = "https://reader.test"
    app = create_app(world.services.open, [origin])
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=origin + "/api/v1/",
                                 headers={"Origin": origin}) as client:
        client.cookies.set(COOKIE, s.token, domain="reader.test")
        path = f"challenges/{q.challenge_id}/answer"
        assert (await client.post(path, json={})).status_code == 422
        assert not (await s.open()).open_challenge.source_viewed
        response = await client.post(path, json={}, headers={"X-Activity-ID": "reveal"})
        assert response.status_code == 200
        assert (await s.open()).open_challenge.source_viewed
        assert response.json() == (await reveal(s, q)).model_dump(mode="json")
        for endpoint in ("books", "reader/open"):
            body = await client.get(endpoint)
            assert body.status_code == 200
            assert all(i["answer"] not in body.text for i in response.json()["ideas"])


async def test_ownership_and_activity_validation(world):
    s, other = await world.visitor(), await world.visitor()
    q, _ = await s.ask()
    for student, challenge in [(other, q), (s, q.model_copy(update={"challenge_id": "unknown"}))]:
        with refuses("not_found"):
            await reveal(student, challenge)
    for key in [None, "", "bad key", "x" * 65]:
        with refuses("invalid_input"):
            await reveal(s, q, key)
    await s.read(1, "taken")
    with refuses("request_conflict"):
        await reveal(s, q, "taken")
    assert not (await s.open()).open_challenge.source_viewed


async def test_pending_assessment_blocks_reveal_even_after_source_view(world):
    s = await world.visitor()
    q, _ = await s.ask()
    await s.look(q)
    world.gate = asyncio.Event()
    task = asyncio.create_task(s.answer(q, PARTIAL))
    try:
        await world.being_checked()
        with refuses("in_progress"):
            await reveal(s, q)
    finally:
        world.gate.set()
        await task
    assert (await reveal(s, q)).challenge_id == q.challenge_id


@pytest.mark.parametrize("private", [False, True])
async def test_bad_criterion_is_fatal_but_bad_excerpt_is_nullable(world, private):
    configure(world)
    s = await world.visitor()
    if private:
        await grant(s)
        q = (await start(s, (await add(s, text=TEXT)).book.book_id)).challenge
    else:
        q, _ = await s.ask()
    with transaction(world.path, write=True) as db:
        key, criterion = db.execute(
            "SELECT idea_id, criterion FROM required_ideas JOIN challenges USING(question_id)"
            " WHERE challenge_id=? ORDER BY start_offset", (q.challenge_id,)).fetchone()
        db.execute("UPDATE required_ideas SET criterion='wrong' WHERE idea_id=?", (key,))
    expires = await s.expires_at()
    world.wait(hours=1)
    with refuses("unavailable"):
        await reveal(s, q)
    assert await s.expires_at() == expires
    assert not (await s.open()).open_challenge.source_viewed
    with transaction(world.path, write=True) as db:
        db.execute("UPDATE required_ideas SET criterion=?, excerpt='wrong' WHERE idea_id=?", (criterion, key))
    first, second = (await reveal(s, q)).ideas
    assert first.answer == criterion and first.evidence is None and second.evidence is not None
