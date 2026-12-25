# Smriti AI · Service contract · v0.3 approved

Approved async Python interfaces, 25 December 2026 (N1–N4). See [routes and error table](api-contract.md) and [records and state](data-contract.md). No framework, database or external provider is selected here.

## Boundary

Claude owns route wiring, HTTP parsing, cookie and status handling, serialization and local PDF extraction. Codex owns session resolution, business validation, persistence, assessment, evidence and all provider access. No upload or OCR operation is introduced.

Inject a request-scoped service bundle with a unit-of-work factory, session-scoped repositories, clock, random ID source, activity classifier, deadline, policy, assessor and speech adapter. Use a fixed clock and deterministic substitutes for later tests. Bind the cookie via resolve for every protected operation. Context contains the server session identity, expiry, consent snapshot, optional activity ID and deadline. Never accept a session identity from JSON. Use current persisted consent and session state at dispatch, even if a request began earlier.

| Owner | Signature | Effect |
|---|---|---|
| SessionService | `start(cookie: Optional[str]) -> SessionGrant` | Reuse active or create new. Private token and created flag stay in the route layer. Serialize only SessionInfo. |
| SessionService | `resolve(cookie: Optional[str], activity_id: Optional[str]) -> Context` | Internal. Pass the route’s X-Activity-ID or None into Context. Reject missing, expired or revoked sessions with session_expired. Resolution alone never extends lifetime. |
| SessionService | `set_consent(ctx: Context, text_assessment: bool, speech: bool) -> Consent` | Replace both values atomically. False withdraws future permission. No provider call. |
| ReadingService | `open_reader(ctx: Context) -> Opening` | Read book, bookmark, ReviewSummary and open_challenge in one snapshot. Include active location and persisted source flag without revealing criteria. No renewal. |
| ReadingService | `read_page(ctx: Context, book_id: str, page: int) -> Page` | Return immutable page with recall availability. |
| ReadingService | `save_bookmark(ctx: Context, book_id: str, page: int) -> Bookmark` | Validate page and upsert per session and book. |
| ChallengeService | `create_challenge(ctx: Context, book_id: str, page: int, review_of: Optional[str]) -> ChallengeGrant` | Under a per-session question lock follow the lifecycle rules. Return Challenge and internal created flag for 201/200. |
| ChallengeService | `mark_source_viewed(ctx: Context, challenge_id: str) -> SourceView` | Route accepts only true. Persist a monotonic flag on the owned open challenge. Serialize with submissions. Return in_progress during grading and challenge_closed for a new mark on a closed challenge. A previously saved mark replays successfully. |
| SpeechService | `transcribe(ctx: Context, audio: AudioInput) -> Transcript` | Validate speech consent, file size, duration, codec and silence. AudioInput holds the file and declared media type. No grading. |
| AssessmentService | `submit_attempt(ctx: Context, challenge_id: str, client_request_id: str, answer: str, source_viewed: bool, feedback_language: str) -> Feedback` | Apply atomic submission below. |
| EvidenceService | `verify(page: Page, ideas: list[RequiredIdea]) -> list[Optional[Evidence]]` | Internal. Check ranges against immutable text. Check ambiguity server-side only. Return one slot per idea in page order, null for unusable positions. |
| SpeechService | `synthesize(ctx: Context, attempt_id: str) -> AudioOutput` | Check ownership and speech permission. Render safe messages and hint only in the stored Feedback.language. Return bytes and media type. |
| ReviewService | `due_reviews(ctx: Context) -> ReviewSummary` | Use the same ordering, schedule and clock as opening. |
| SessionService | `delete_session(cookie: Optional[str]) -> None` | Invalidate and delete private records atomically. Missing is a no-op. Clear the cookie. |

## Session and challenge transactions

- Apply the [session policy](data-contract.md#session-policy) on successful student activity only. Use the [renewal table](api-contract.md#operations) and optional X-Activity-ID from the route. Only renew after a qualifying success. Atomically deduplicate renewal by session and activity ID for the session lifetime. Ignore absent or previously consumed IDs for renewal. Record only the first effective source mark. A newly saved assessment requires a matching activity ID and client_request_id. Reject a missing or mismatched grading header as invalid_input before grading. Do not infer intent from cookie presence. Background refreshes, duplicate network deliveries and failures never renew expiry. Return expiry to cookie handling via request-scoped session metadata. Use the refreshed expiry for SessionInfo. Reject expired work before extending. Delete private records at expiry using the same cleanup as manual deletion, even without another visit.
- Check ownership before state, due time or provider dispatch. Missing and foreign references yield not_found. For read_page, save_bookmark and create_challenge, return not_found for an integer page outside 1 through total_pages. If a page has no question return not_found. Validate prepared criteria, page association and all spans before creating a challenge. A broken prepared question yields unavailable and no new challenge.
- Enforce a single open challenge and a single schedule per session and stable question using transactional uniqueness. Serialize challenge creation, explicit review transition and grading for that key. Do not close a challenge while a live grading claim exists. Resolve duplicate creation by returning the existing challenge. For an owned due review_of matching the open challenge with latest result uncertain, return that same challenge with created=false and source flag intact before any closure. Otherwise follow [review transitions](data-contract.md#challenge-lifecycle) before deciding whether to create a successor.

## Atomic submission

1. Validate session, ownership and input. Bind (session, client_request_id) to the exact challenge_id, answer, source_viewed and feedback_language in a short transaction. Check existing keys before challenge closure. Changed inputs give request_conflict. Replay saved feedback verbatim without a second write, charge or schedule change. Replay of a saved grade is a read, never a new external check.
2. For new grading require active text consent and a supported feedback_language from SessionInfo. Reject an unsupported selection with invalid_input. A new submission to a closed challenge gives challenge_closed. Serialize attempts per question. Concurrent requests receive in_progress with Retry-After. Reserve a time-limited work token. Release the claim on failure, keeping the ID bound for a safe retry. Reject stale owners at commit. A recorded true or a submitted true makes the attempt assisted. Never clear true because a later body says false.
3. Outside the transaction, recheck permission before calling an adapter. Minimize provider input. Treat answers and page text as data. Require a supported judgment for each required ID exactly once. Reject unreliable criteria or unusable model output with unavailable and no grade. Generate safe messages and a non-revealing hint in the selected language. Preserve the original page and excerpt language. For a trustworthy assessment with a positioning failure only, keep the grade, return null for the affected evidence and still save the schedule. Never invent an excerpt.
4. Recheck session, permission, challenge and work token. In one transaction persist the attempt, feedback snapshot, source flag, challenge state, activity expiry and review change. An uncertain result keeps the prior date. Failures roll back result writes. Deletion or expiry prevents late writes. A lost response can be replayed. An external timeout may still incur cost.

## Error mapping and later tests

Proposed budgets are 2 seconds for local work, 15 for speech and 20 for grading. Propagate remaining deadlines. Never grade timeouts as incorrect. Use speech_timeout or assessment_timeout for those deadlines, unavailable for temporary dependency failures and internal_error for unexpected faults. No automatic paid retries.

ServiceError carries a stable code and optional retry delay. Routes use the [HTTP table](api-contract.md#errors) for status and retryable. Handle bad_json, forbidden_origin, unknown routes (404 not_found), unsupported methods (405 method_not_allowed with Allow) and page parsing (422 invalid_input for a non-integer) at the HTTP boundary. Use consent_required for missing grants, invalid_input for bad fields, audio_too_large for either audio limit, unsupported_media for formats, silence for empty speech and rate_limited for quotas. Never log raw answers, audio or tokens.

Later integration tests should race duplicate starts and submissions, replay after closure, change a bound answer, withdraw consent before dispatch, delete during grading and check isolation with two sessions. With a test clock, check background polling, expiry without return, early practice, due transitions, assisted reload and both uncertainty cases. Fixture consistency cannot establish runtime behavior.
