"""A recording reaches the service unchanged, and nothing else gets through."""
import base64

import pytest

from backend.app.api.uploads import MAX_AUDIO_BYTES
from backend.tests.http.sample_services import SOUND, SPOKEN, example
from backend.tests.http.test_errors import assert_error

WAV = ("answer.wav", SOUND, "audio/wav")


def upload(site, *, activity_id="act-voice", **options):
    headers = {"X-Activity-ID": activity_id} if activity_id else {}
    return site.browser.post("/api/v1/speech/transcribe", headers=headers, **options)


def upload_raw(site, content, media_type='multipart/form-data; boundary="line"'):
    headers = {"Content-Type": media_type} if media_type else {}
    return site.browser.post("/api/v1/speech/transcribe", headers=headers, content=content)


def form(*parts, end="--line--\r\n"):
    return b"".join(b"--line\r\n" + part + b"\r\n" for part in parts) + end.encode()


def part(name="audio", filename="answer.wav", data=b"sound"):
    extra = f'; filename="{filename}"' if filename is not None else ""
    head = f'Content-Disposition: form-data; name="{name}"{extra}\r\nContent-Type: audio/wav\r\n\r\n'
    return head.encode() + data


def heard(site):
    return [call[1] for call in site.services.calls if call[0] == "transcribe"]


@pytest.mark.parametrize("media_type", ["audio/wav", "audio/webm;codecs=opus"])
def test_every_byte_of_a_recording_arrives(site, media_type):
    site.start_question()
    response = upload(site, files={"audio": ("answer", SOUND, media_type)})
    case = example("transcript")
    assert (response.status_code, response.json()) == (case["status"], case["response"])
    assert [(audio.data, audio.media_type) for audio in heard(site)] == [(SOUND, media_type)]


@pytest.mark.parametrize("data", [b"", b"\r\n", b"\r\n\r\n", b"x--line", b"sound\r\n", b"\r\n-- line--"])
def test_bytes_that_look_like_the_form_are_kept(site, data):
    site.start_question()
    assert upload_raw(site, form(part(data=data))).status_code == 200
    assert heard(site)[0].data == data


def test_a_recording_is_not_shown_when_logged(site):
    site.start_question()
    upload(site, files={"audio": WAV})
    assert "RIFF" not in repr(heard(site)[0])


class TestSize:
    def test_the_largest_allowed_recording_fits(self, site):
        site.start_question()
        data = b"\x00" * MAX_AUDIO_BYTES
        assert upload(site, files={"audio": ("answer.wav", data, "audio/wav")}).status_code == 200
        assert len(heard(site)[0].data) == 5_242_880

    def test_one_byte_more_does_not(self, site):
        site.start_question()
        data = b"\x00" * (MAX_AUDIO_BYTES + 1)
        assert_error(upload(site, files={"audio": ("answer.wav", data, "audio/wav")}), "audio_too_large")
        assert not heard(site)

    def test_a_huge_upload_is_refused_without_reading_it_all(self, site):
        site.start_question()
        sent = 0

        def chunks():
            nonlocal sent
            for _ in range(1000):
                sent += 1
                yield b" " * 100_000

        assert_error(upload_raw(site, chunks()), "audio_too_large")
        assert not heard(site)


@pytest.mark.parametrize("media_type", [None, "", "audio/wav", "application/json", "multipart/mixed; boundary=line"])
def test_only_a_form_is_accepted(site, media_type):
    site.start_question()
    assert_error(upload_raw(site, form(part()), media_type), "unsupported_media")


@pytest.mark.parametrize(
    "content",
    [
        b"",
        b"sound",
        form(),
        form(part(name="other")),
        form(part(filename=None)),
        form(part(), part()),
        form(part(), part(name="extra")),
        form(part(name="extra", filename=None), part()),
        form(part(), end=""),
        form(part(), end="--line\r\n"),
        form(part()) + b"more",
        b"before" + form(part()),
        form(b'Content-Disposition: form-data; name="audio"; filename="a.wav"'),
        form(b"\r\n\r\nsound"),
        form(part().replace(b"form-data", b"attachment")),
        form(part()).replace(b"line", b"other"),
    ],
)
def test_exactly_one_recording_is_needed(site, content):
    site.start_question()
    assert_error(upload_raw(site, content), "invalid_input")
    assert not heard(site)


@pytest.mark.parametrize("boundary", ["", "; boundary=", "; boundary=" + "a" * 71])
def test_a_form_needs_a_proper_boundary(site, boundary):
    site.start_question()
    assert_error(upload_raw(site, form(part()), "multipart/form-data" + boundary), "invalid_input")


class TestListening:
    def test_feedback_comes_back_as_sound(self, site):
        site.start_question()
        site.play("partial-answer")
        response = site.send("POST", "/speech/synthesize", {"attempt_id": "a1"}, "act-listen")
        assert (response.status_code, response.content) == (200, SOUND)
        assert response.headers["Content-Type"] == "audio/wav"
        assert response.headers["Cache-Control"] == "no-store"
        assert site.services.calls[-1] == ("synthesize", "a1")

    def test_another_student_cannot_hear_it(self, site):
        site.start_question()
        site.play("partial-answer")
        other = site.new_browser()
        other.post("/api/v1/sessions", json={})
        case = example("foreign-playback")
        reply = other.post(case["path"], json=case["request"])
        assert (reply.status_code, reply.json()) == (case["status"], case["response"])

    @pytest.mark.parametrize("attempt_id", [None, 1, ["a1"]])
    def test_the_id_is_never_converted(self, site, attempt_id):
        site.start_question()
        assert_error(site.send("POST", "/speech/synthesize", {"attempt_id": attempt_id}), "invalid_input")


def test_both_keep_the_session_alive_once(site):
    site.start_question()
    site.play("partial-answer")
    site.wait(days=1)
    first = upload(site, files={"audio": WAV})
    assert "smriti_session=token-1" in first.headers["Set-Cookie"]
    assert "Set-Cookie" not in upload(site, files={"audio": WAV}).headers
    assert "Set-Cookie" not in upload(site, files={"audio": WAV}, activity_id=None).headers
    site.wait(days=1)
    listened = site.send("POST", "/speech/synthesize", {"attempt_id": "a1"}, "act-listen")
    assert "smriti_session=token-1" in listened.headers["Set-Cookie"]


def test_nothing_is_heard_or_spoken_without_permission(site):
    site.start_question()
    site.play("partial-answer")
    site.send("PUT", "/sessions/current/consent", {"text_assessment": True, "speech": False}, "act-change")
    assert_error(upload(site, files={"audio": WAV}), "consent_required")
    assert_error(site.send("POST", "/speech/synthesize", {"attempt_id": "a1"}), "consent_required")


@pytest.mark.parametrize("missing", ["none", "gone"])
def test_without_a_voice_service_both_say_unavailable(site, missing):
    site.start_question()
    site.play("partial-answer")
    if missing == "none":
        site.services.speech = None
    else:
        del site.services.speech
    assert_error(upload(site, files={"audio": WAV}), "unavailable")
    assert_error(site.send("POST", "/speech/synthesize", {"attempt_id": "a1"}), "unavailable")


class TestHearingTheQuestion:
    PATH = "/challenges/q1/listen"

    def test_words_and_sound_come_back_together(self, site):
        site.start_question()
        response = site.send("POST", self.PATH, {"language": "hi"}, "act-hear")
        assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
        body = response.json()
        assert list(body) == ["challenge_id", "language", "question", "audio"]
        assert (body["challenge_id"], body["language"], body["question"]) == ("q1", "hi", SPOKEN["hi"])
        assert base64.b64decode(body["audio"], validate=True) == SOUND
        assert site.services.calls[-1] == ("read_question", "q1", "hi")

    def test_an_unknown_language_or_question_is_refused(self, site):
        site.start_question()
        assert_error(site.send("POST", self.PATH, {"language": "fr"}, "act-hear"), "invalid_input")
        assert_error(site.send("POST", "/challenges/q9/listen", {"language": "hi"}, "act-hear"), "not_found")

    def test_it_needs_the_permission_for_voice(self, site):
        site.start_question()
        site.send("PUT", "/sessions/current/consent", {"text_assessment": True, "speech": False}, "act-change")
        assert_error(site.send("POST", self.PATH, {"language": "hi"}, "act-hear"), "consent_required")

    def test_without_a_voice_service_it_says_unavailable(self, site):
        site.start_question()
        site.services.speech = None
        assert_error(site.send("POST", self.PATH, {"language": "hi"}, "act-hear"), "unavailable")
