# Smriti AI · HTTP contract · v0.3 approved

Approved with N1–N4 on 25 December 2026. The route prefix remains /api/v1. Read with [services](service-contract.md), [data and lifecycle](data-contract.md) and [synthetic examples](fixtures/v0.3/). Use v0.3 fixtures only with this version. Earlier examples remain historical. No deployment or provider compatibility is implied.

## Session and transport

Use UTF-8 JSON with exactly the documented keys unless marked multipart, binary or empty. Reject malformed JSON with bad_json, wrong media with unsupported_media and invalid fields with invalid_input. GET and DELETE have no body. Send Cache-Control: no-store.

Use an opaque server-issued guest cookie (Secure, HttpOnly, SameSite=Lax, Path=/). Align cookie expiry with server expiry and refresh both together. Never pass tokens in JSON, URLs or logs. Require a configured, exact Origin on browser writes. Reject missing or foreign origins with forbidden_origin. Prefer same-origin HTTPS. Development may explicitly allow http://localhost:5173 with credentialed requests and exact-origin CORS, never wildcard credentials. Validate cookie behavior on each target browser. Use HTTPS for phone testing. These are test requirements, not verified capabilities.

POST /sessions returns or starts a session. DELETE is idempotent even after expiry. Other routes require a resolved active session or return session_expired. Look up private objects by session and ID before checking their state. Unknown routes, absent resources and foreign objects return the same not_found envelope.

## Operations

All paths below follow /api/v1. Named JSON examples refer to the response inside each fixture. Service names map directly to the [signature table](service-contract.md#boundary).

| Method and path | Input | Success | Renews session | Operation |
|---|---|---|---|---|
| POST /sessions | `{}` | 201 created or 200 reused, SessionInfo including feedback_languages (session-created) | No on reuse, initialize on creation | start |
| PUT /sessions/current/consent | `{"text_assessment":true,"speech":false}` | 200 Consent, echo both persisted values | Yes | set_consent |
| GET /reader/open | — | 200 Opening (opening-new, opening-returning) | No | open_reader |
| GET /books/{id}/pages/{page} | /books/seed/pages/1 | 200 Page (sample-page-one, sample-page) | Yes | read_page |
| PUT /bookmarks/{book_id} | /bookmarks/seed with `{"page":2}` | 200 `{"book_id":"seed","page":2}` | Yes | save_bookmark |
| POST /challenges | `{"book_id":"seed","page":2,"review_of":null}` | 201 new or 200 existing Challenge (challenge, challenge-resumed, review-challenge) | Yes, deliberate start or resume | create_challenge |
| PUT /challenges/{id}/source-view | `{"source_viewed":true}` | 200 same object, safe to repeat | Yes, first mark | mark_source_viewed |
| POST /speech/transcribe | multipart field audio, one file | 200 Transcript (transcript) | Yes | transcribe |
| POST /attempts | AttemptInput (partial-answer, assisted-retry) | 200 Feedback including replay or null evidence | Yes, new grade only | submit_attempt |
| POST /speech/synthesize | `{"attempt_id":"a1"}` | 200 audio/wav bytes for safe feedback | Yes | synthesize |
| GET /reviews/due | — | 200 ReviewSummary, e.g. `{"due_reviews":[],"next_review_at":null}` | No | due_reviews |
| DELETE /sessions/current | — | 204 empty, clear cookie | No, ends session | delete_session |

## Renewal rules

“Yes” requires successful student initiation. The optional request header `X-Activity-ID` carries one opaque, session-unique ID per deliberate action. When present, the full value must contain 1–64 ASCII letters, digits, hyphens or underscores. Set it for every such action on eligible routes. For POST /attempts this header is required and must equal client_request_id, otherwise return 422 invalid_input. Keep the ID across network retries. A fresh intentional resume can return 200 and renew. A replay, repeated source mark, duplicate grade, error, background request or startup restoration never renews. New sessions start at 14 days. A cookie alone never extends a session.

Do not prefetch pages. An automatic page fetch on entry omits the header. A deliberate page turn carries it. Opening the app, restoring a session or polling for reviews never extends expiry, even with the header. The header describes client intent for renewal only. It grants no access and provides no billing or write deduplication guarantee. Include it in the development CORS header list if applicable.

## Reader flow

1. Start or reuse the guest session. Prompt once before the first check, earlier if voice is requested. Let the student change each choice later. A null consent means unanswered. Both permissions are effectively off. Explicit refusal is remembered. Reading and deletion always remain available in an active session. Text assessment requires text_assessment. Transcription and synthesis require speech. A voice answer also needs text_assessment to be graded. Consult server consent on every operation. Remove v0.1 per-call consent flags. Before live processing confirm the disclosure of data, recipient and duration, including provider retention.
2. Read one Opening before rendering any page. If open_challenge is present, offer to continue that question with the passage hidden, even without a bookmark or due review. Restore its book, page and source_viewed. Retain the resume card for bookmarks and due reviews, but never automatically reveal the active page. With no active question, bookmark or due review, fetch page 1. Display exact text with a language tag. Disable recall when recall_available is false. A direct request there returns not_found. The sample question is on page 2.
3. Send review_of null to continue the active question or for regular practice or the latest graded challenge_id from a due item for review. See [challenge lifecycle](data-contract.md#challenge-lifecycle). When review_of names an open due challenge whose latest result is uncertain, return that same ID with 200 and preserve its source flag before considering a successor. Hide text visually and from screen readers during recall. Restore source_viewed from the returned Challenge. No grading criteria or positions are sent with it.
4. Always offer typing. Record with tap to start and stop. Proposed audio input is audio/webm;codecs=opus or audio/wav (16 kHz mono PCM16). Limit decoded duration to 60 seconds and file size to 5 MiB (5,242,880 bytes), inclusive. Verify actual bytes, codec and duration. Convert to the WAV profile on the client where WebM is unavailable or offer typing. Microphone denial stays local. Silence allows re-recording. Transcripts are editable. Submit only confirmed text, 1–2,000 Unicode code points, never all whitespace.
5. Show words and icons, written messages and a separate hint. Apply the [visibility rules](data-contract.md#evidence-and-visibility) to every span before revealing any. Keep hidden excerpts out of playback. An explicit **Show in book** records the source marker before opening the page, including if the student requests it before their first answer. Apply this guard to every path back to the active page, including reload and bookmark navigation. On challenge_closed, allow reading immediately without changing the completed grade. For any other marker error keep the passage hidden and offer recovery. Previously recorded true can be reused. A hint or automatic reveal never sets the marker. For an already closed challenge, opening the book cannot retroactively alter a grade.
6. Offer the session's feedback_languages with English (en) selected by default. Send the student's selection as feedback_language on each attempt, independent of the answer and book languages. An unavailable selection gives 422 invalid_input before grading. Keep the selection in client state for this version. Return the chosen tag in Feedback.language and use it for messages, hint and spoken feedback. Preserve original source text.
7. Use a fresh client_request_id for each deliberate answer. Freeze the submitted body and ID for network retries. Keep drafts in memory on transient errors. Show an outstanding time at or before now as “Due now”. Otherwise show the localized saved review time and preserve the bookmark. Explain expiry and offer a new session without resubmitting old work. Offer **Delete my data** visibly.

## Errors

Return `{"error":{"code":"silence","retryable":false,"message":"Record again or type your answer.","language":"en"}}` with the matching HTTP status. Branch on code. A true retryable flag allows a user-requested retry of the unchanged request when the cause clears. Never auto-repeat paid work. New audio, edited answers or permission changes require a new action. Include Retry-After in integer seconds for rate_limited and in_progress. See [errors](fixtures/v0.3/errors.json) and [header examples](fixtures/v0.3/retry-after.json).

| HTTP | Code | retryable |
|---|---|---|
| 400 | bad_json | false |
| 401 | session_expired | false |
| 403 | forbidden_origin | false |
| 403 | consent_required | false |
| 404 | not_found | false |
| 405 | method_not_allowed | false |
| 409 | request_conflict | false |
| 409 | challenge_closed | false |
| 409 | in_progress | true |
| 409 | review_not_due | false |
| 413 | audio_too_large | false |
| 415 | unsupported_media | false |
| 422 | invalid_input | false |
| 422 | silence | false |
| 429 | rate_limited | true |
| 500 | internal_error | false |
| 503 | unavailable | true |
| 504 | speech_timeout | true |
| 504 | assessment_timeout | true |

For a known path and unsupported HTTP method return 405 method_not_allowed with an Allow header listing the methods actually supported on that path. The example uses GET for /reader/open. Parse a matched page parameter separately so a non-integer yields 422 invalid_input. For page reads, bookmark saves and challenge creation, an integer outside 1 through total_pages returns 404 not_found. An unknown path gives 404 not_found. Handle configured CORS preflight separately.

Use internal_error for unexpected defects, unavailable for temporary service failures. A failed highlight alone is a successful feedback response with nullable evidence. The old invalid_evidence error is retired. Never include answer text, provider details or credentials in error messages.
