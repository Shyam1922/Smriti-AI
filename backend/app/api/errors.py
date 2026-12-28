"""The approved error replies from contracts/api-contract.md, v0.3, contracts/v0.4/api-contract.md and contracts/v0.10."""
from collections.abc import Mapping

from fastapi.responses import JSONResponse

# code: (HTTP status, whether the student may send the same request again, message)
ERRORS = {
    "bad_json": (400, False, "Check the request format."),
    "session_expired": (401, False, "Start a fresh session."),
    "forbidden_origin": (403, False, "Use the application origin."),
    "consent_required": (403, False, "Choose whether to share this input."),
    "not_found": (404, False, "This item is unavailable."),
    "method_not_allowed": (405, False, "Use a supported method for this route."),
    "request_conflict": (409, False, "Use a new request ID for a changed answer."),
    "challenge_closed": (409, False, "Open a new challenge."),
    "in_progress": (409, True, "Wait for the current submission."),
    "review_not_due": (409, False, "This review is not due yet."),
    "book_limit": (409, False, "Delete a chapter before adding another."),
    "replacement_unavailable": (409, False, "Continue with the current question."),
    "audio_too_large": (413, False, "Record a shorter answer."),
    "image_too_large": (413, False, "Send a smaller picture."),
    "body_too_large": (413, False, "Send a smaller request."),
    "unsupported_media": (415, False, "Try a supported format or type."),
    "invalid_input": (422, False, "Check the supplied fields."),
    "silence": (422, False, "Record again or type your answer."),
    "no_question": (422, True, "We couldn't make a question for this page. Try again or keep reading."),
    "rate_limited": (429, True, "Wait before trying again."),
    "internal_error": (500, False, "We could not complete this request."),
    "unavailable": (503, True, "The service is temporarily unavailable."),
    "speech_timeout": (504, True, "Speech processing timed out."),
    "assessment_timeout": (504, True, "Your answer is still available. Try again."),
    "generation_timeout": (504, True, "Writing the question took too long."),
    "scan_timeout": (504, True, "Reading the page took too long."),
}
# These two always say how many seconds to wait, even if the service doesn't.
_DEFAULT_WAIT = {"in_progress": 2, "rate_limited": 30}


def error_response(
    code: str, retry_after: int | None = None, headers: Mapping[str, str] | None = None
) -> JSONResponse:
    status, retryable, message = ERRORS[code]
    headers = dict(headers or {})
    if code in _DEFAULT_WAIT:
        headers["Retry-After"] = str(retry_after or _DEFAULT_WAIT[code])
    error = {"code": code, "retryable": retryable, "message": message, "language": "en"}
    return JSONResponse({"error": error}, status, headers)
