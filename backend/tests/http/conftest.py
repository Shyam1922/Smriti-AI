import warnings
from datetime import datetime, timedelta

import pytest
from anyio.from_thread import BlockingPortal, start_blocking_portal
from starlette.exceptions import StarletteDeprecationWarning

from backend.app.main import create_app
from backend.tests.http.sample_services import SampleServices, example

with warnings.catch_warnings():
    # The test client suggests a newer HTTP package. The one we have still works.
    warnings.simplefilter("ignore", StarletteDeprecationWarning)
    from fastapi.testclient import TestClient

ORIGIN = "https://smriti.test"


class Site:
    """The app with stand-in services, a clock that tests can move, and one student's browser."""

    def __init__(self, portal: BlockingPortal):
        self.portal = portal
        self.now = datetime.fromisoformat(example("session-created")["now"])
        self.services = SampleServices(lambda: self.now)
        self.app = create_app(self.services.connect, [ORIGIN])
        self.browser = self.new_browser()

    def new_browser(self) -> TestClient:
        browser = TestClient(self.app, base_url=ORIGIN, headers={"Origin": ORIGIN})
        browser.portal = self.portal
        return browser

    def wait(self, **time) -> None:
        self.now += timedelta(**time)

    def send(self, method, path, body=None, activity_id=None, **options):
        headers = {"X-Activity-ID": activity_id} if activity_id else {}
        if body is not None:
            options["json"] = body
        return self.browser.request(method, f"/api/v1{path}", headers=headers, **options)

    def play(self, name: str, **changes):
        """Sends an approved example's request at the example's own time."""
        case = example(name)
        if "now" in case:
            self.now = datetime.fromisoformat(case["now"])
        body = case["request"] and {**case["request"], **changes}
        activity_id = case.get("request_headers", {}).get("X-Activity-ID")
        path = case["path"].removeprefix("/api/v1")
        return self.send(case["method"], path, case["request"] if body is None else body, activity_id)

    def start(self) -> None:
        assert self.play("session-created").status_code == 201

    def start_question(self) -> None:
        self.start()
        self.send("PUT", "/sessions/current/consent", {"text_assessment": True, "speech": False}, "act-allow")
        assert self.play("challenge").status_code == 201


@pytest.fixture(scope="session")
def portal():
    """One event loop for every test. One per request can use up all of Windows' local ports."""
    with start_blocking_portal() as portal:
        yield portal


@pytest.fixture
def site(portal) -> Site:
    return Site(portal)
