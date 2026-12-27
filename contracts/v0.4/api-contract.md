# Smriti AI HTTP contract v0.4 — draft 2

27 December 2026 · Pending Claude review and Shyam approval. No runtime change.
This is a delta against the [approved v0.3 HTTP contract](../api-contract.md).
Read with [data](data-contract.md), [services](service-contract.md) and [synthetic cases](../fixtures/v0.4/).
All 12 baseline operations, status codes and safeguards continue except where explicitly amended here.
Keep /api/v1. Deploy compatible client and server together only after separate approval.
The approved direction covers pasted chapters, replacement and the 5 × 6,000 limits.
The interface details below are proposals.

## New operations

Paths relative to /api/v1. All require an active guest. Apply v0.3 exact Origin on writes, cookie,
no-store, errors, strict JSON and empty GET and DELETE bodies. Resolve every private reference
within the session before inspecting state. No owner or provider IDs from clients.

| Method and path | Input | Success | Renews | Service |
|---|---|---|---|---|
| GET /books | — | 200 Library | never | list_books |
| POST /books | ChapterInput | 201 Book on creation, 200 same Book on replay | creation | add_book |
| DELETE /books/{book_id} | — | 204 empty | first deletion | delete_book |
| PUT /sessions/current/chapter-consent | ChapterConsent | 200 ChapterConsent | changed value | set_chapter_consent |
| POST /challenges/{challenge_id}/replace | `{}` | 201 Challenge, 200 on replay while still current | new challenge | replace_challenge |

GET /books always includes the sample. Select a book by deliberate page read, using its bookmark
or page 1 after the source guard below. A saved chapter opens on page 1. Saving, listing, reading,
bookmarking and deleting never send its contents to a model. Confirm deletion locally first.
Sample deletion, a missing or foreign book and a second deletion all return 404 not_found.

For POST /books accept application/json through 96 KiB (98,304 bytes) including escaped Unicode.
Return 413 body_too_large above that, 422 invalid_input for field violations. Keep all other
body limits. Never truncate text. Enforce the five-book limit after checking successful replay.

## Existing operations and client flow

1. Fetch GET /reader/open and GET /books on startup. Opening keeps its exact shape and selects
   the last used book. Its bookmark belongs to that book. Its latest open_challenge can belong to another book. Display all due items
   across books and use Library for all active questions. Merge an active and due item with the
   same challenge ID into one review action. Refresh both snapshots after mutations or when stale.
2. GET /books/{id}/pages/{page} retains Page. For private books recall_available means a question
   exists or the page is eligible for generation. Availability never grants permission. The page and GET /books may load in parallel. Keep the passage out of the visible and
   accessibility trees until both current requests succeed. Discard stale replies. Before
   revealing a page, check Library for that book and page. If active, offer hidden resume or mark
   the source via the existing PUT before revealing. If the mark reports challenge_closed,
   recheck for a replacement before revealing. On lookup failure keep the page hidden. Recheck on navigation and tab return. Fetching
   for hidden feedback validation must omit the activity header and keep the text inaccessible.
3. POST /challenges keeps the v0.3 body and Challenge response. With review_of null on an eligible
   private page without a question, generate on this deliberate action only. Return 201 on success.
   Reuse prepared questions for practice and reviews. Resume existing open challenges with 200.
   Ineligible pages without a question return 404. A supplied review_of never generates content.
   Keep sample behaviour unchanged. Allow a 25-second client wait for generation or replacement.
4. Before sending private content, explain that Sarvam receives the page for question writing,
   the previous question for replacement,
   selected excerpts and the confirmed answer for marking, and optionally recordings and spoken
   feedback text. Explain local and provider retention separately. Ask for chapter permission
   before generation. GET /books reports the saved choice. Use the new PUT to grant or withdraw it. Keep PUT /sessions/current/consent unchanged for the two earlier permissions.
   Existing text and speech choices stay independent. See the [permission rules](data-contract.md#permissions).
   Never silently carry forward consent to a new purpose. Keep live private processing off pending
   verified retention and approved disclosure.
5. Offer **Ask me something else** when the returned private challenge ID is listed in
   replaceable_ids after refreshing GET /books. Warn that success discards the draft and can
   consume one request. Keep the question, source state and draft until success. On success
   clear its draft and show the new question with text hidden. Refresh on stale/conflict errors.
6. POST /attempts, source marking, transcription and synthesis keep their wire formats. Bind
   feedback, drafts and playback to the correct book and challenge. On deletion clear related
   drafts, visible responses and cached audio. Ignore late client replies. Session expiry or
   deletion clears all private UI state. On 404 refresh the library without exposing another book.

## Action IDs and failures

ChapterInput.client_request_id must equal X-Activity-ID or return 422 invalid_input.
Require X-Activity-ID on the four new writes and POST /challenges for private books. Preserve
the v0.3 syntax and POST /attempts rules. Missing required or malformed ID gives 422 invalid_input.
For existing challenge creation validate private ownership before requiring a private-only header.
Use a separate fresh ID per operation, even for multiple writes initiated by one press. New writes and private starts explicitly bind IDs as
[described here](service-contract.md#delivery), extending v0.3 renewal semantics.
Never repeat paid work automatically, including on reload, network failure or double tap.

Use the v0.3 Error envelope and status table plus these rows. Messages are safe English examples.

| HTTP | Code | retryable | Message |
|---|---|---|---|
| 409 | book_limit | false | Delete a chapter before adding another. |
| 409 | replacement_unavailable | false | Continue with the current question. |
| 413 | body_too_large | false | Send a smaller request. |
| 422 | no_question | true | We couldn't make a question for this page. Try again or keep reading. |
| 504 | generation_timeout | true | Writing the question took too long. |

For the four new writes and private starts only, after any error response except in_progress
use a fresh ID on the next deliberate attempt. Correct permanent errors first. For in_progress
or no response, reuse the original ID and identical input on deliberate retry. A saved failure
ends that action. Explain that a fresh generation may spend another request. Never auto-retry.
Existing assessment replay rules remain unchanged.
Keep Retry-After on 409 in_progress and 429 rate_limited. Return 403 consent_required
before any unauthorized dispatch and 503 unavailable for disabled or unavailable dependencies.
Unsupported methods return 405 with Allow, including both GET and POST for /books.
