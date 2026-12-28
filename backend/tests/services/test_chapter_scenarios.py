"""Exercise the approved synthetic scenarios through real HTTP, services and SQLite."""
import asyncio
import json
from datetime import datetime, timedelta

import httpx
import pytest

from backend.app.main import create_app
from backend.app.schemas.assessment import ChapterReply
from backend.tests.services.test_private_books import FIXTURES, STEPS, configure, grant

ORIGIN = "https://reader.test"


def substitute(value, ids):
    if isinstance(value, dict):
        return {key: substitute(item, ids) for key, item in value.items()}
    if isinstance(value, list):
        return [substitute(item, ids) for item in value]
    if isinstance(value, str) and "T11:" in value:
        return datetime.fromisoformat(value).astimezone(datetime.fromisoformat("2026-12-27T06:00:00Z").tzinfo)
    return ids.get(value, value)


@pytest.mark.asyncio
@pytest.mark.parametrize("branch", [None, *FIXTURES["cases"]], ids=["steps", *(c["name"] for c in FIXTURES["cases"])])
async def test_scenarios(world, monkeypatch, branch):
    # Explicitly injected local doubles. Exercise normal accounting, with sockets blocked by the runner.
    monkeypatch.setenv("SMRITI_LIVE_CHAPTERS", "1")
    monkeypatch.setenv("SMRITI_LIVE_CHECKS", "1")
    calls, ids = [], {}
    entered, resume = asyncio.Event(), asyncio.Event()
    name = branch["name"] if branch else ""
    active = ""

    async def write(segments, previous, seconds):
        calls.append("write")
        if active == "generation_timeout":
            raise TimeoutError
        if active == "consent_required":
            await grant(student, False)
        if active == "busy":
            entered.set()
            await resume.wait()
        question = STEPS["replaced" if previous else "written"]["response"]["question"]
        return dict(question=question, language="en", ideas=[
            dict(first_segment=n, last_segment=n, label=label, criterion=label,
                 hint="What connects the two parts?", hint_hi="दोनों हिस्सों में क्या संबंध है?")
            for n, label in zip([1, 1 if active == "bad-generation" else 2], ["water uptake", "water transport"])
        ])

    async def grade(answer, seconds):
        calls.append("grade")
        return ChapterReply(ideas=[dict(idea_id=i.idea_id, status=status)
                                   for i, status in zip(answer.ideas, ["covered", "missing"])])

    services = configure(world, offline=False, generate=write, private_check=grade)
    world.now = datetime.fromisoformat("2026-12-27T06:00:00Z")
    student = await world.visitor()
    app = create_app(services.open, [ORIGIN])
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=ORIGIN,
                                 headers={"Origin": ORIGIN}) as client:
        from backend.app.api.requests import COOKIE

        client.cookies.set(COOKIE, student.token, domain="reader.test")

        async def play(case):
            nonlocal active
            active = case["name"]
            before = len(calls)
            path = "/".join(ids.get(p, p) for p in case["path"].split("/"))
            body = substitute(case["request"], ids)
            if name.startswith("read-only") and active in ("created", "creation-replay"):
                body["text"] = "Water moves."
            opts = {}
            if body is not None:
                opts["content"] = json.dumps(body, separators=(",", ":")).encode() + b" "*case.get("padding_bytes", 0)
            headers = {"Content-Type": "application/json", **case.get("request_headers", {})}
            response = await client.request(case["method"], path, headers=headers, **opts)
            assert response.status_code == case["status"], (active, response.text)
            assert len(calls)-before == case["dispatches"]
            if case["status"] == 204:
                assert not response.content
                return
            got, expected = response.json(), case["response"]
            if response.is_error:
                for field in ("code", "retryable", "language"):
                    assert got["error"][field] == expected["error"][field]
                if "headers" in case:
                    assert response.headers["Retry-After"] == case["headers"]["Retry-After"]
                return
            if active == "created":
                ids["b1"] = got["book_id"]
            if active in ("written", "replaced", "private-due"):
                ids[expected["challenge_id"]] = got["challenge_id"]
            if active == "assisted-grade":
                ids.update(a1=got["attempt_id"], root=got["ideas"][0]["idea_id"], stem=got["ideas"][1]["idea_id"])
            if name.startswith("read-only") and active == "page":
                return
            if "books" in expected:
                # Both frozen library examples precede the first assessment.
                expected = {**expected, "books": [dict(book, missed=0) for book in expected["books"]]}
            if active == "two-due":
                expected = {**expected, "due_reviews": sorted(expected["due_reviews"], key=lambda d: ids[d["challenge_id"]])}
            for field in ("assessed_at", "next_review_at"):
                if got.get(field):
                    got[field] = datetime.fromisoformat(got[field])
            for item in got.get("due_reviews", []):
                item["due_at"] = datetime.fromisoformat(item["due_at"])
            assert got == substitute(expected, ids), active

        for step in FIXTURES["steps"]:
            await play(step)
            if branch and step["name"] == branch["after"]:
                break
        if not branch:
            return
        if name == "sixth":
            for n in range(4):
                key = f"extra{n}"
                await services.books.add_book(await student._context(key), key, "extra", "Read only.")
        if name in ("foreign", "not_found"):
            client.cookies.clear()
            client.cookies.set(COOKIE, (await world.visitor()).token, domain="reader.test")
        if name == "two-due":
            seed, _ = await student.ask()
            await student.answer(seed, verdict=("covered", "missing"))
            ids["q3"] = seed.challenge_id
        if name in ("private-due", "two-due"):
            world.wait(minutes=11)
        if name == "rate_limited":
            world.now += timedelta(hours=12, minutes=29)
            monkeypatch.setenv("SMRITI_APP_DAILY_REQUESTS", "1")
        if name == "in_progress":
            active = "busy"
            job = asyncio.create_task(services.challenges.create_challenge(
                await student._context("busy"), ids["b1"], 1, None))
            await asyncio.wait_for(entered.wait(), 2)
            try:
                await play(branch)
            finally:
                resume.set()
                await job
        else:
            await play(branch)
