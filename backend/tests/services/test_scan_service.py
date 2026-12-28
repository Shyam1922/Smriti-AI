"""One-page scan flow through the real services, with no external traffic."""
import asyncio
import hashlib
import time
from types import SimpleNamespace

import httpx
import pytest

from backend.app.database.sqlite import transaction
from backend.app.integrations.sarvam import scans
from backend.app.main import create_app
from backend.app.schemas.assessment import FEEDBACK_LANGUAGES
from backend.app.services.bundle import Services
from backend.tests.services.conftest import refuses

pytestmark = pytest.mark.asyncio
# Minimal JPEG framing for mock transport. No image decoder runs in these tests.
JPEG = bytes.fromhex("ffd8 ffc0 000b 08 0001 0001 01 011100 ffda 0008 01 0100 003f00") + b"test-pixels\xff\xd9"
PRIVATE = "private-print"
LINK = "https://example.invalid/private-scan"
JOB = "test-job-123"


def result(blocks=None):
    if blocks is None:
        blocks = [
            {"layout_tag": "paragraph", "reading_order": 3, "text": PRIVATE},
            {"layout_tag": "image", "reading_order": 2, "text": "invented description"},
            {"layout_tag": "section-title", "reading_order": 1, "text": " Title "},
        ]
    return {"job_id": JOB, "status": "completed", "documents": [
        {"status": "completed", "source_file": {"url": LINK},
         "pages": [{"status": "completed", "blocks": blocks}]}]}


@pytest.fixture
def provider(monkeypatch):
    for name in ("CHAPTERS", "SCANS"):
        monkeypatch.setenv("SMRITI_LIVE_" + name, "1")
    monkeypatch.setenv("SARVAM_API_KEY", "mock-only")
    monkeypatch.setenv("SMRITI_SESSION_DAILY_REQUESTS", "20")
    monkeypatch.setenv("SMRITI_APP_DAILY_REQUESTS", "200")
    mock = SimpleNamespace(calls=[], states=["completed"], result=result(), fail=None)

    async def respond(req):
        mock.calls.append(req)
        assert req.url.host == "api.sarvam.ai" and req.headers["api-subscription-key"] == "mock-only"
        assert 0 < max(req.extensions["timeout"].values()) <= 20
        if mock.fail:
            return await mock.fail(req)
        if req.method == "POST":
            assert req.url.path == "/doc-ai/v1/job/parse"
            return httpx.Response(202, json={"job_id": JOB})
        assert req.method == "GET" and "Idempotency-Key" not in req.headers
        if req.url.path == f"/doc-ai/v1/job/{JOB}/status":
            return httpx.Response(200, json={"status": mock.states.pop(0)})
        assert req.url.path == f"/doc-ai/v1/job/{JOB}/results"
        return httpx.Response(200, json=mock.result)

    def transport(**opts):
        assert opts == {"retries": 0, "trust_env": False}
        return httpx.MockTransport(respond)

    async def tick(seconds):
        assert seconds == 1

    monkeypatch.setattr(httpx, "AsyncHTTPTransport", transport)
    monkeypatch.setattr(scans, "asyncio", SimpleNamespace(sleep=tick, timeout=asyncio.timeout))
    return mock


def configure(world, practice=False):
    world.services = Services(world.path, world.check, lambda: world.now, offline_demo=practice)
    return world.services


@pytest.mark.parametrize("chapters,scan,practice,enabled", [
    ("1", "1", False, True), ("0", "1", False, False), ("1", "true", False, False),
    ("1", None, False, False), ("1", "1", True, False),
])
async def test_switches(world, monkeypatch, provider, chapters, scan, practice, enabled):
    monkeypatch.setenv("SMRITI_LIVE_CHAPTERS", chapters)
    if scan is None:
        monkeypatch.delenv("SMRITI_LIVE_SCANS")
    else:
        monkeypatch.setenv("SMRITI_LIVE_SCANS", scan)
    services = configure(world, practice)
    grant = await services.sessions.start(None)
    assert grant.session.scans is enabled
    assert (await services.sessions.start(grant.token)).session.scans is enabled
    assert (services.scans is not None) is enabled
    assert not provider.calls


@pytest.mark.parametrize("language", FEEDBACK_LANGUAGES)
async def test_route_job_and_minimal_storage(world, provider, language, caplog):
    services = configure(world)
    provider.states = ["queued", "processing", "completed"]
    origin = "https://reader.test"
    app = create_app(services.open, [origin])
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=origin + "/api/v1/",
                                 headers={"Origin": origin}) as client:
        assert (await client.post("sessions", json={})).json()["scans"] is True
        world.wait(minutes=1)
        headers = {"X-Activity-ID": "scan-page-a", "Content-Type": "image/jpeg"}
        reply = await client.post(f"scans/pages?language={language}", content=JPEG, headers=headers)
        assert reply.status_code == 200 and "set-cookie" in reply.headers
        assert reply.json() == {"text": "Title\n\n" + PRIVATE, "left_out": 1}
        duplicate = await client.post(f"scans/pages?language={language}", content=JPEG, headers=headers)
        assert duplicate.status_code == 409
    assert len(provider.calls) == 5
    sent = provider.calls[0]
    code = "od-IN" if language == "or" else language + "-IN"
    assert JPEG in sent.content and b'filename="page.jpg"' in sent.content
    for name, value in [("language", code), ("output_format", "json"), ("content_type", "printed")]:
        assert f'name="{name}"\r\n\r\n{value}\r\n'.encode() in sent.content
    session = world.rows("sessions", "session_id")[0][0]
    digest = hashlib.sha256(f"{session}\0scan-page-a\0{language}\0".encode() + JPEG).hexdigest()
    assert sent.headers["Idempotency-Key"] == digest
    assert session.encode() not in sent.content and b"scan-page-a" not in sent.content
    assert world.rows("session_usage", "requests") == world.rows("app_usage", "requests") == [(1,)]
    assert not world.rows("private_books") and not world.rows("chapter_settings")
    with transaction(world.path) as db:
        assert db.execute("PRAGMA user_version").fetchone()[0] == 5
    stored = world.path.read_bytes()
    for value in (PRIVATE, LINK, JOB, "test-pixels", "invented description", digest):
        assert value.encode() not in stored and value not in caplog.text


@pytest.mark.parametrize("state", ["failed", "rejected", "cancelled", "unknown", "partially_completed"])
async def test_terminal_states(world, provider, state):
    services = configure(world)
    ctx = await (await world.visitor(False))._context("scan")
    provider.states = [state]
    if state == "partially_completed":
        provider.result["status"] = state
        provider.result["documents"][0]["pages"][0]["blocks"] = []
        page = await services.scans.read_page(ctx, "hi", JPEG)
        assert (page.text, page.left_out) == ("", 0)
    else:
        with refuses("unavailable"):
            await services.scans.read_page(ctx, "hi", JPEG)
        assert len(provider.calls) == 2


async def test_strict_reading_order_and_omissions():
    keep = ["headline", "section-title", "paragraph", "list", "list-item", "quote"]
    omit = ["image", "image-caption", "table", "formula", "header", "footer", "page-number",
            "footnote", "figure", "unknown"]
    blocks = [{"layout_tag": tag, "text": tag, "reading_order": n} for n, tag in enumerate(keep + omit)]
    page = scans.extract_page(result(blocks[::-1]))
    assert page.text.split("\n\n") == keep and page.left_out == len(omit)
    assert scans.extract_page(result(blocks[len(keep):])).text == ""


@pytest.mark.parametrize("case,code", [
    ("deadline", "scan_timeout"), ("network", "unavailable"), ("limit", "rate_limited"),
    ("redirect", "unavailable"), ("malformed", "unavailable"), ("unsafe_job", "unavailable"),
])
async def test_safe_failure_no_repeat(world, provider, case, code):
    services = configure(world)
    ctx = await (await world.visitor(False))._context("scan")
    before = ctx.expires_at

    async def fail(req):
        if case == "deadline":
            await asyncio.Event().wait()
        if case == "network":
            raise httpx.ConnectError(PRIVATE)
        if case == "limit":
            return httpx.Response(429, headers={"Retry-After": "12"})
        if case == "redirect":
            return httpx.Response(307, headers={"Location": LINK})
        if case == "unsafe_job":
            return httpx.Response(201, json={"job_id": "../outside"})
        return httpx.Response(200, content=b"invalid")

    provider.fail = fail
    if case == "deadline":
        ctx.deadline = time.monotonic() + 0.25
    with refuses(code) as caught:
        await services.scans.read_page(ctx, "or", JPEG)
    if case == "limit":
        assert caught.error.retry_after == 12
    assert len(provider.calls) == 1 and ctx.expires_at == before
    assert world.rows("session_usage", "requests") == [(1,)]


@pytest.mark.parametrize("case,code", [
    ("language", "invalid_input"), ("activity", "invalid_input"), ("media", "unsupported_media"),
    ("truncated", "unsupported_media"), ("size", "image_too_large"), ("key", "unavailable"),
    ("timeout", "scan_timeout"), ("off", "unavailable"), ("session", "rate_limited"), ("app", "rate_limited"),
])
async def test_no_dispatch(world, provider, monkeypatch, case, code):
    services = configure(world)
    ctx = await (await world.visitor(False))._context(None if case == "activity" else "scan")
    image = {"media": b"not jpeg", "truncated": JPEG[:-1], "size": b"x" * (3 * 1024 * 1024 + 1)}.get(case, JPEG)
    if case == "key":
        monkeypatch.delenv("SARVAM_API_KEY")
    if case == "timeout":
        ctx.deadline = time.monotonic() - 1
    if case == "off":
        monkeypatch.setenv("SMRITI_LIVE_SCANS", "0")
    if case in ("session", "app"):
        monkeypatch.setenv(f"SMRITI_{case.upper()}_DAILY_REQUESTS", "0")
    with refuses(code):
        await services.scans.read_page(ctx, "od" if case == "language" else "en", image)
    assert not provider.calls and not world.rows("app_usage") and not world.rows("chapter_actions")
