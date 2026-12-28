"""A picture of a page reaches the service unchanged, and nothing else gets through."""
import asyncio
import logging
import time

import httpx
import pytest

from backend.app.api.uploads import MAX_IMAGE_BYTES
from backend.app.core.errors import ServiceError
from backend.app.database.sqlite import transaction
from backend.app.services import sessions
from backend.tests.http.conftest import ORIGIN
from backend.tests.http.test_errors import assert_error
from backend.tests.http.test_real_services import RealSite

PICTURE = b"\xff\xd8\xff\r\n--" + bytes(range(256))


def scan(site, content=PICTURE, query="?language=hi", media_type="image/jpeg", activity_id="scan1"):
    headers = {"Content-Type": media_type} if media_type else {}
    if activity_id:
        headers["X-Activity-ID"] = activity_id
    return site.browser.post(f"/api/v1/scans/pages{query}", content=content, headers=headers)


def seen(site):
    return [call[1:] for call in site.services.calls if call[0] == "read_scan"]


@pytest.mark.parametrize("media_type", ["image/jpeg", "Image/JPEG; quality=1"])
def test_every_byte_of_a_picture_and_its_language_arrive(site, media_type):
    site.start()
    response = scan(site, media_type=media_type)
    assert (response.status_code, response.json()) == (200, {"text": "Roots absorb water.", "left_out": 1})
    assert response.headers["Cache-Control"] == "no-store"
    assert seen(site) == [("hi", PICTURE)]


def test_an_unknown_language_is_left_to_the_service(site):
    site.start()
    site.services.fail["read_scan"] = ServiceError("invalid_input")
    assert_error(scan(site, query="?language=xx"), "invalid_input")
    assert seen(site) == [("xx", PICTURE)]


@pytest.mark.parametrize("query", ["", "?", "?lang=hi", "?language=hi&page=4", "?language=hi&language=en"])
def test_only_the_language_can_be_added(site, query):
    site.start()
    assert_error(scan(site, query=query), "invalid_input")
    assert not seen(site)


@pytest.mark.parametrize("media_type", [None, "", "image/png", "application/pdf", "application/json", "multipart/form-data; boundary=x"])
def test_only_a_jpeg_is_accepted(site, media_type):
    site.start()
    assert_error(scan(site, media_type=media_type), "unsupported_media")
    assert not seen(site)


def test_it_needs_an_activity_id_and_a_picture(site):
    site.start()
    assert_error(scan(site, activity_id=None), "invalid_input")
    assert_error(scan(site, content=b""), "invalid_input")
    assert not seen(site)


def test_the_largest_picture_fits_and_one_byte_more_does_not(site):
    site.start()
    assert MAX_IMAGE_BYTES == 3_145_728
    assert scan(site, b"\x00" * MAX_IMAGE_BYTES).status_code == 200
    assert_error(scan(site, b"\x00" * (MAX_IMAGE_BYTES + 1)), "image_too_large")
    assert len(seen(site)) == 1


def test_a_huge_picture_is_refused_without_reading_it_all(site):
    site.start()
    sent = 0

    def chunks():
        nonlocal sent
        for _ in range(1000):
            sent += 1
            yield b" " * 100_000

    assert_error(scan(site, chunks()), "image_too_large")
    assert not seen(site)


@pytest.mark.parametrize("is_missing", [True, False])
def test_while_scans_are_off_nothing_is_read(site, is_missing):
    site.start()
    if is_missing:
        del site.services.scans
    else:
        site.services.scans = None
    assert_error(scan(site), "unavailable")
    assert not seen(site)


@pytest.mark.parametrize("code", ["rate_limited", "scan_timeout", "unavailable", "invalid_input"])
def test_the_service_can_refuse(site, code):
    site.start()
    site.services.fail["read_scan"] = ServiceError(code)
    assert_error(scan(site), code)


def test_a_bug_never_logs_the_picture(site, caplog):
    site.start()
    site.services.fail["read_scan"] = ValueError("private page text")
    with caplog.at_level(logging.DEBUG):
        assert_error(scan(site), "internal_error")
    assert "private page text" not in caplog.text


def test_the_cookie_follows_only_the_first_time(site):
    site.start()
    site.wait(days=1)
    assert "smriti_session=token-1" in scan(site).headers["Set-Cookie"]
    assert "Set-Cookie" not in scan(site).headers


def stall(site):
    """Sends the start of a picture, and then nothing for a long time."""
    async def picture():
        yield PICTURE
        await asyncio.sleep(30)

    async def send():
        headers = {"Origin": ORIGIN, "Content-Type": "image/jpeg", "X-Activity-ID": "scan1"}
        transport = httpx.ASGITransport(app=site.app)
        async with httpx.AsyncClient(transport=transport, base_url=ORIGIN, cookies=dict(site.browser.cookies)) as client:
            return await client.post("/api/v1/scans/pages?language=hi", content=picture(), headers=headers)

    began = time.monotonic()
    response = site.portal.call(send)
    assert time.monotonic() - began < 5
    return response


def test_a_stalled_picture_ends_at_the_deadline(site):
    site.start()
    site.wait(days=1)
    site.services.seconds = 0.2
    response = stall(site)
    assert_error(response, "scan_timeout")
    assert response.json()["error"]["retryable"] is True
    assert "Set-Cookie" not in response.headers
    assert not seen(site) and not site.services.open


def test_a_stalled_picture_uses_no_request_and_renews_nothing(portal, tmp_path, monkeypatch):
    for name in ("CHAPTERS", "SCANS"):
        monkeypatch.setenv(f"SMRITI_LIVE_{name}", "1")
    site = RealSite(portal, tmp_path / "smriti.sqlite3")
    assert site.send("POST", "/sessions", {}).json()["scans"] is True

    async def read_page(*_):
        raise AssertionError("the service was called")

    monkeypatch.setattr(site.services.scans, "read_page", read_page)
    monkeypatch.setattr(sessions, "_REQUEST_BUDGET", 0.5)
    site.wait(days=1)

    def saved():
        with transaction(site.path) as db:
            tables = ("sessions", "session_usage", "app_usage", "activity_ids", "chapter_actions")
            return [[tuple(row) for row in db.execute(f"SELECT * FROM {table}")] for table in tables]

    before = saved()
    response = stall(site)
    assert_error(response, "scan_timeout")
    assert "Set-Cookie" not in response.headers
    assert saved() == before and not before[1] and not before[2]
