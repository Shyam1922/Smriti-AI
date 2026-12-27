# Smriti AI service contract v0.4 — draft 2

27 December 2026 · Pending review and approval. Extend [v0.3 services](../service-contract.md)
using [HTTP](api-contract.md) and [data](data-contract.md). All baseline operations remain async
with their existing signatures. No migration or provider request is authorized by this document.

## Boundary

Claude owns HTTP, app wiring, client and local splitting in backend/app/documents.
Codex owns shared schemas, authorization, database, services, evidence, quotas and provider calls.
Inject the deterministic splitter at app construction. No service imports a route or calls a model
through the splitter. The five new route operations are async.

| Bundle member | Signature | Result |
|---|---|---|
| books | `list_books(ctx: Context) -> Library` | One snapshot of accessible books, consent and replaceable IDs |
| books | `add_book(ctx: Context, client_request_id: str, title: str, text: str) -> BookGrant` | Validate, split locally, persist owned book and pages atomically |
| books | `delete_book(ctx: Context, book_id: str) -> None` | Owner-only cascading removal |
| sessions | `set_chapter_consent(ctx: Context, chapter_processing: bool) -> ChapterConsent` | Set only this purpose, invalidate pending work on withdrawal |
| challenges | `replace_challenge(ctx: Context, challenge_id: str) -> ChallengeGrant` | Serialize with create, source marks and grading on this page |

BookGrant has book: Book and created: bool. Like ChallengeGrant, serialize only the contained
record. The splitter is `split_pages(text: str) -> list[list[str]]`, the segments of each page in order.
A page's text is its segments joined. Validate that all segments joined equal the input.
Store the segment boundaries with the page and never derive them again.
Bad user input yields invalid_input. Splitter invariant failures yield internal_error without a save.

## Delivery

Use the existing shared activity namespace for new actions. Bind (session, activity ID) to operation, route IDs and exact decoded fields on the new writes
and private challenge starts. Compare exact strings before normalization. Use first-use binding
and transactional uniqueness. Resolve session and ownership before replay. Reuse with other input
returns request_conflict. Duplicate concurrent work gives in_progress and Retry-After in seconds.
Keep bindings within the session. Store a server-side digest of the canonical request
(fixed field order, UTF-8, no text transformations) instead of another copy of pasted text.
Treat object key order and JSON escape spelling as insignificant. Never cache raw credentials
or return a stale consent grant. On deletion drop affected digests as well as payloads.

- A successful creation replay returns the same book even at capacity. If deleted, its consumed
  create ID gives request_conflict without rebuilding the book. Missing or deleted target IDs
  otherwise yield not_found. Delete is effect-idempotent. Replaying consent never rewrites
  a newer choice. Return the saved choice if still current, otherwise request_conflict.
- Replay a successful start or replacement by its original ID before testing whether its
  parent is closed. Return the same current open challenge with its latest source flag.
  If the result has since closed or been replaced return challenge_closed. New replacement
  requests for closed parents give challenge_closed, other ineligible owned requests give
  replacement_unavailable. Existing v0.3 review matching and uncertain priority still apply.
- The following rule applies only to question generation, including replacement.
  For pre-dispatch failures with a lost reply, allow same-ID recovery of unchanged input.
  After a definitive error follow the [client retry rules](api-contract.md#action-ids-and-failures).
  After dispatch, save the outcome including generation failures. Same-ID retry returns the
  saved result or failure without another dispatch. If a dispatched lease expires with unknown
  outcome, invalidate its token and record generation_timeout. Never automatically reclaim it
  for a paid retry. Explain that another intentional generation needs a fresh ID and may cost
  credits, even when the error permits retry. Do not change baseline assessment replay rules.

## Question generation

1. Resolve the owner, page, current question and requested review or replacement. On an ordinary
   start reuse an existing prepared question via v0.3. Never generate on a review, on startup,
   for seed or on a page read. On an eligible initial start or replacement require current
   chapter permission. Acquire one expiring per-session/book/page claim under a short write
   transaction. Serialize with other starts, source marks, grades and replacements. Competing
   mutations give in_progress while a live claim exists. Deletion and withdrawal take priority.
2. Immediately before dispatch recheck live session, owner, permission revision, page version,
   target question, claim token, deadline, provider configuration and opt-in. Require SMRITI_LIVE_CHAPTERS
   (default off) plus SMRITI_LIVE_CHECKS for private generation, replacement and grading,
   or plus SMRITI_LIVE_SPEECH for private playback. Unattached transcription uses the speech
   switch alone. Keep consent checks independent. Disabled provider paths return unavailable.
   Block provider-backed work in offline_demo. There, permit explicitly injected trusted local
   generators and checkers with the same consent, validation, concurrency and replay rules,
   no provider fallback and no usage charges. Keep practice visibly labeled. Live private
   processing requires confirmed retention and separate approval. For provider work only,
   reserve one shared request in
   the existing atomic guest and app IST counters (defaults 20 and 200). Persist dispatch state
   with the reservation. A denied or disabled request spends nothing. A sent failure or timeout
   retains the reservation. No automatic retries. Maximum 20 seconds total generation time,
   including local work, with a 30-second claim. Use the earlier of context and operation deadlines.
3. Outside the write transaction call Sarvam 105B once with fixed instructions, schema and
   only the selected page as an ordered list of numbered segments. For replacement also supply its previous question to avoid duplication.
   Treat page and prior question as untrusted data. Do not send any title, session, other page
   or prior answer. Limit output to 1,024 tokens. Parse one complete strict JSON result.
4. Internal Generation contains only question (1–300 code points), language (BCP 47 tag),
   ideas (exactly two). Each idea contains only criterion (1–240), first_segment and
   last_segment (one-based inclusive integers, never booleans, quotes or offsets),
   hint (1–160) and label (1–80, safe English topic for feedback). Reject blank fields,
   duplicate keys, invalid types, unknown fields, controls, incomplete responses, duplicate
   criteria, repeated questions or invalid evidence. Require valid Unicode and count lengths in code points. Question language must agree with a
   known page language. For und use the returned tag for the question. Hints and labels
   use English for the initial feedback setting. Render all text as plain text.
   For leakage checks, casefold, split on Unicode whitespace, strip Unicode punctuation
   (categories P*) from both ends of each token and drop empty tokens. Reject a question, hint or label that contains, as consecutive tokens, the whole evidence range, any evidence segment of four or more tokens, or any eight tokens of the range. Require at least three tokens in each evidence range. Reject tokenless evidence or output fields
   and a replacement equal to its immediate predecessor under this comparison.
   Validate spans using
   [page rules](data-contract.md#pages-and-evidence). These checks cannot guarantee semantic
   correctness, language quality or absence of paraphrased answers. Include human evaluation.
5. Invalid generated content gives no_question. Dependency errors give unavailable, quota
   exhaustion rate_limited and expired generation generation_timeout. Recheck all guards before
   saving, including unchanged permission revision across withdrawal and regrant. Atomically
   allocate server IDs, persist verified criteria and offsets, switch the current question,
   open the challenge, save the replay outcome and renew once. Failed work releases claims
   without altering prior learning state. A stale worker cannot commit or clear another claim.
   Expired session gives session_expired, deleted chapter not_found, revoked permission
   consent_required. Apply the same ownership and late-write checks to grading and playback.

## Grading and persistence

Replace the seed-only internal checker input with a server-resolved snapshot of the question,
two ordered ideas, criteria, excerpts and confirmed answer. Keep the sample's canonical
validation and outcomes. Clients never supply criteria, evidence or owner. Revalidate question,
page and verified idea associations at start, dispatch and commit. Send only the question,
idea IDs, criteria, supporting sentences and confirmed answer for grading. Accept one judgment
for each expected ID exactly once. Preserve v0.3 status precedence, safe written feedback,
evidence masking and timing. For private ideas use “You explained {label}.” only for covered,
“This idea is missing.” for missing, “This part doesn't match your page.” for contradicted and
“This idea is unclear.” for uncertain. For partial use the first uncovered idea's hint.
For uncertainty ask for clarification without naming a label. For complete return null hint.
Never read excerpts aloud. One grading request uses the same shared limits as generation
and speech. No provider calls for a successful saved replay.

Future migration must preserve sample sessions, timestamps, evidence and saved replays.
Scope every book lookup to the guest or the shared seed. Replace the existing unique
(book_id, page) question constraint with one current version per page and retained history.
Enforce the five-book cap inside the insert transaction. Recheck isolation on joins and
delete dependents in a transaction that respects cyclic attempt references. Purge private
caches on withdrawal as appropriate and on deletion. Preserve aggregate request counts.

## Required implementation checks

Run the [synthetic cases](../fixtures/v0.4/scenarios.json) and baseline seed regressions.
Race two creates at four books, two starts on an empty page, replacement against a grade
and source mark, consent withdrawal followed by regrant, deletion during dispatch and a
late worker after expiry. Assert one winning write and no extra dispatch. Test disjoint guests,
same titles, guessing foreign child IDs, missing headers, 6,000 vs 6,001 code points including
emoji, combining marks, a long segment and repeated sentences. Verify resume and multiple due
items across books, the uncertain exception, cookie renewal, quota exhaustion, midnight rollover,
migration twice, keyboard and screen-reader hiding. Offline mocks first. Live evaluation requires
separate approval and confirmed provider retention for private use.
