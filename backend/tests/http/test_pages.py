"""One server shows the built app and answers its requests, and shows nothing else."""
import pytest

from backend.app import main
from backend.app.main import create_app
from backend.tests.http.conftest import ORIGIN, Site, TestClient
from backend.tests.http.test_errors import ROUTES, allowed, assert_error


@pytest.fixture
def folder(tmp_path):
    (tmp_path / "secret.txt").write_text("private")
    built = tmp_path / "dist"
    (built / "assets").mkdir(parents=True)
    (built / "index.html").write_text("<title>Smriti AI</title>", encoding="utf-8")
    (built / "assets" / "index-abc.js").write_text("start()")
    (built / "notes.txt").write_text("private")
    return built


@pytest.fixture
def site(portal, folder):
    site = Site(portal)
    site.app = create_app(site.services.connect, [ORIGIN], pages=folder)
    site.browser = site.new_browser()
    return site


def test_the_home_page_is_the_built_app(site):
    page = site.browser.get("/")
    assert (page.status_code, page.text) == (200, "<title>Smriti AI</title>")
    assert page.headers["Content-Type"] == "text/html; charset=utf-8"
    # A new version of the app must be noticed at once.
    assert page.headers["Cache-Control"] == "no-store"
    assert site.browser.head("/").status_code == 200


def test_the_home_page_may_only_use_its_own_files_and_the_microphone(site):
    headers = site.browser.get("/").headers
    rules = dict(rule.strip().split(" ", 1) for rule in headers["Content-Security-Policy"].split(";"))
    assert rules["default-src"] == "'self'"
    assert rules["frame-ancestors"] == rules["object-src"] == rules["base-uri"] == "'none'"
    assert rules["media-src"] == "blob:"
    assert "unsafe" not in headers["Content-Security-Policy"] and "http" not in headers["Content-Security-Policy"]
    assert "microphone=(self)" in headers["Permissions-Policy"] and "camera=()" in headers["Permissions-Policy"]
    assert headers["X-Content-Type-Options"] == "nosniff"


def test_built_files_are_kept_by_the_browser(site):
    script = site.browser.get("/assets/index-abc.js")
    assert (script.status_code, script.text) == (200, "start()")
    assert script.headers["Cache-Control"] == "public, max-age=31536000, immutable"
    assert "javascript" in script.headers["Content-Type"]


@pytest.mark.parametrize(
    "path",
    [
        "/index.html", "/samples.html", "/notes.txt", "/assets", "/assets/", "/assets/missing.js",
        "/assets/../notes.txt", "/assets/%2e%2e/notes.txt", "/assets/..%2f..%2fsecret.txt", "/assets/..%5c..%5csecret.txt",
        "/docs", "/openapi.json", "/api/v1/unknown", "/api/v1/",
    ],
)
def test_nothing_else_is_shown(site, path):
    assert_error(site.browser.get(path), "not_found")


def test_the_api_still_answers_as_before(site):
    site.start()
    assert site.send("GET", "/reader/open").status_code == 200
    for _, path, _ in ROUTES:
        wrong = site.send("PATCH", path)
        assert (wrong.status_code, wrong.headers["Allow"]) == (405, allowed(path))
        assert_error(wrong, "method_not_allowed")


def test_without_the_folder_there_is_no_home_page(portal):
    assert_error(Site(portal).browser.get("/"), "not_found")


def test_the_real_app_shows_it_when_told_where_it_is(portal, folder, tmp_path, monkeypatch):
    monkeypatch.setenv("SMRITI_DATABASE", str(tmp_path / "data" / "smriti.sqlite3"))
    monkeypatch.setenv("SMRITI_ORIGIN", ORIGIN)
    monkeypatch.setenv("SMRITI_PAGES", str(folder))
    browser = TestClient(main.start(), base_url=ORIGIN, headers={"Origin": ORIGIN})
    browser.portal = portal
    assert browser.get("/").text == "<title>Smriti AI</title>"
    assert browser.post("/api/v1/sessions", json={}).status_code == 201

    # A forgotten build stops the start, instead of showing an empty site.
    (folder / "index.html").unlink()
    with pytest.raises(RuntimeError, match="npm run build"):
        main.start()
