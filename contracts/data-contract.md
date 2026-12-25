# Smriti AI · Data contract · v0.3 approved

Read with [HTTP](api-contract.md) and [services](service-contract.md). Consent choices, guest lifetime and deletion, initial intervals, visibility and the 500/503 split are settled product decisions. Approved with N1–N4 on 25 December 2026.

## Wire records

All listed keys required. A question mark permits JSON null. Use UTF-8, BCP 47 language tags, one-based integer pages through total_pages and RFC 3339 times with Z or explicit offset. Compare instants and display local time. Use globally unique opaque random IDs for live private resources. Always query by both session and ID. Scope client_request_id uniqueness to the session. `X-Activity-ID` must match `[A-Za-z0-9_-]{1,64}` over the entire value. On POST /attempts this constraint also applies to client_request_id because the two must match. Fixture aliases q1, q2, i1 and similar are deterministic stand-ins. Book IDs identify immutable shared editions.

| Record | Fields and constraints |
|---|---|
| Consent | text_assessment and speech, independent booleans |
| SessionInfo | expires_at (time), consent (Consent?, null until answered), feedback_languages (distinct enabled tags including en, English first) |
| Book | book_id, title, language, total_pages |
| Page | book_id, page, total_pages, language, text (exact immutable string), recall_available (boolean) |
| Bookmark | book_id, page |
| DueReview | challenge_id (latest graded), book_id, page, due_at |
| ReviewSummary | due_reviews (array with due_at ≤ now, ordered by due_at then challenge_id), next_review_at (time?, earliest outstanding including overdue) |
| Opening | book (Book), bookmark (Bookmark?), due_reviews and next_review_at as in ReviewSummary, open_challenge (OpenChallenge?, null if none). Check the active question before revealing text, even with no bookmark or due item. |
| OpenChallenge | All Challenge fields plus book_id and page. The sample has one eligible question. Return its active challenge even while the next review is still in the future. No embedded passage, ideas or positions. |
| Challenge input | book_id, page, review_of (prior challenge ID or null) |
| Challenge | challenge_id, question, language, source_viewed (boolean). Omit idea text, criterion, positions and excerpts. |
| SourceView | source_viewed (true only) |
| Transcript | text, language. Editable before assessment. |
| AttemptInput | challenge_id, client_request_id, answer (nonblank string, ≤2,000 Unicode code points before any normalization), source_viewed (boolean), feedback_language (required supported tag, client default en) |
| Feedback | attempt_id, challenge_id, language (messages and hint), result, ideas (two IdeaFeedback records for the sample), hint (string?), retry_allowed (boolean), assessed_at (time), next_review_at (time? for this question) |
| IdeaFeedback | idea_id, status, message, evidence (Evidence?). IDs stable across retries. No private criteria. |
| Evidence | page, start, end, excerpt. Book fixed by challenge. |
| Error | error object with code, retryable (boolean), message, language. See HTTP table. |

The reader selects feedback language independently of input language. Default to en. The sample advertises only English until further languages are validated. Send the selected tag explicitly, including on retries. Feedback.language applies to every message and hint. Changing selection requires a fresh intentional submission and ID. Replay keeps the saved language. Leave question, transcript and evidence in their original languages.

## Session policy

Ask once before the first check. A pending choice disables both features. Remember explicit refusals, allow changes and check the current grant before each new use. Text permission governs assessment, speech permission governs transcription and playback generation. Reading does not require either. Withdrawal prevents future processing and is distinct from deletion. Confirm what is sent, to whom and for how long before live use. Provider retention is unknown.

Set expiry at creation plus 14 days, then 14 × 24 hours after each successful student-initiated activity. Examples include deliberately opening a page, changing preferences, bookmarking, submitting an answer or starting a review. Follow the [per-operation renewal rules](api-contract.md#renewal-rules). Reusing a session, automatic restoration, background polls, failed actions and duplicate deliveries do not count. Retain activity IDs only within the owning session and clear them on deletion. At now ≥ expires_at deny access and automatically delete associated student data. A visible **Delete my data** action invokes the same cleanup immediately. Remove grants, session identifiers, stored answers, attempts, challenges, bookmarks, schedules and replay keys while preserving shared sample pages. Discard raw audio after processing. This policy covers app storage only.

## Challenge lifecycle

A prepared question has a stable internal identity and two private RequiredIdea records with criterion, idea_id and verified source. The sample assesses slowing ageing and checking germination. Accept paraphrases. Seed replacement is outside the question.

- With review_of null, return the existing open challenge (200), otherwise create one (201). Early practice uses this path and the same schedule. A double tap or reload must never create two active challenges.
- With review_of set, first check ownership and matching question, book and page. Return an existing open successor for this same parent (200) on replay. Otherwise require the latest graded challenge with a due schedule. An early or stale owned reference returns 409 review_not_due, retryable false. A foreign or mismatched reference returns 404 not_found.
- **Uncertain takes precedence.** If the due reference names the open challenge and its latest assessment is uncertain, return that same challenge (200) with source_viewed unchanged. Keep the outstanding timestamp. Do not close it, create a successor or reset assistance. A past timestamp appears as due now.
- For all other due transitions close the prior challenge, including any still-open partial attempt cycle. If a newer open practice challenge for this question already exists, reuse it as the successor (200) without clearing assistance. Otherwise create a fresh challenge (201). Do not consume the due date on creation. Until grading, repeat opens reuse that successor. After grading point the schedule to the latest graded ID, even when uncertainty preserves a prior due date. Reopening an uncertain challenge for clarification uses its current ID.
- Start source_viewed false on a new challenge. Explicit source viewing makes it true through reloads and retries. A hint, receipt of feedback and automatic reveal of a covered span do not count. Only a fresh challenge resets it. This supports self-study and cannot prove independent recall.

## Assessment and scheduling

Submission states are pending, saved or failed. Each idea is covered, missing, contradicted or uncertain. Any uncertainty makes the result uncertain. Otherwise all covered means complete and any other combination means partial, including nothing covered. Complete closes the challenge with retry_allowed false and null hint. Otherwise leave it open with retry_allowed true and a short hint or clarification without the answer.

| Condition | Single schedule for the question |
|---|---|
| Uncertain | Keep the previous timestamp exactly, including null if absent |
| Partial, including contradiction | assessed_at + 600 seconds |
| Complete with source_viewed true, even on the first submission | assessed_at + 600 seconds |
| Complete without opening the source, including hint-only success | assessed_at + 86,400 seconds |
| Failed operation | No grade or schedule change |

Replace the previous schedule atomically. Never set next_review_at later than expires_at. Three- and seven-day progressions are outside this version.

## Evidence and visibility

Use Unicode code points, zero-based start and exclusive end, without trimming or normalization. Require matching page, integer bounds 0 ≤ start < end ≤ code-point length and exact excerpt. Both boundaries must fall between extended grapheme clusters. Only the server checks ambiguous source matches during evidence location. Send ideas in page order. The reader validates the supplied offsets against that exact text without searching for another match or sorting spans. Reject split letters, duplicates, overlap and out-of-order spans. If grapheme segmentation is unavailable or Unicode versions disagree on a boundary, hide the entire passage and retain written feedback. Convert a boundary k to UTF-16 with `Array.from(text).slice(0, k).join("").length`. Compare the expected excerpt with `Array.from(text).slice(start, end).join("")`. Code-point slicing alone cannot validate grapheme boundaries.

Hide the entire page in recall. Feedback includes one evidence slot per idea. For an otherwise valid assessment a failed position is null. If any slot is missing, null or invalid, keep the entire passage hidden and show written feedback. Otherwise reveal only covered spans. Remove remaining text from the rendered page and accessibility tree, including unassessed sentence 3. Announce “rest of the page is hidden”. Explicit source opening shows the original page without guessed highlights after the active source mark succeeds. A closed challenge permits reading without changing its grade. Other failures to record active access keep the passage hidden. Excerpts can be inspected in the network response.

## Fixture guide

All 30 [v0.3 examples](fixtures/v0.3/) are synthetic. Display **Sample data** in approved previews. Never use fixtures in live results, storage or metrics. Preserve v0.1 and v0.2 as historical examples. Only request and response describe bodies. HTTP examples also carry method, path and status. request_headers carries request metadata and headers describes response headers. Error scenarios can override the base method or path, or use_before_index to select a zero-based setup operation. For a changed request under the same ID expect a conflict. The multipart request represents file metadata without real audio. Other wrapper fields (now, after, before, session, expect, cases and scenarios) describe setup or expectations. Execute before operations after the named predecessor. Each branch is independent. Assume an active owning session with needed grants unless testing consent or another session. A scenario base supplies a request template, not necessarily a completed prior write.

| Files (omit .json) | Inspect |
|---|---|
| session-created, consent-granted, consent-withdrawn | Unanswered, granted and explicit refusal. Try each mixed choice independently. |
| opening-new, sample-page-one, sample-page | Open page 1 without recall, then navigate to page 2. |
| opening-active-challenge | Reload at 10:01 after partial-answer. Resume q1 with hidden text even without a bookmark. Do not renew on opening. |
| uncertain-review-resumed | Mark q2 viewed after uncertainty. Resume at 10:15 with 200, preserve 10:12 and the true flag. A correct answer at 10:16 would schedule 10:26. |
| challenge, transcript, partial-answer | Hide criteria, edit transcript, reveal i1 only. |
| challenge-resumed, assisted-first-attempt | Inspect embedded source marker and restored true. First assisted success uses 600 seconds. |
| successful-retry, assisted-retry | Alternate branches from partial-answer with the same answer and different source access. |
| opening-returning, review-challenge, uncertain-existing-review | After assisted-retry and bookmarking page 2, the 10:12 review is due at 10:13 IST. q1 becomes q2. Uncertainty at 10:14 keeps 10:12. |
| contradicted-answer, uncertain-answer, nothing-covered | Independent first answers. Check second status, null-date preservation and zero visible spans. |
| null-evidence, invalid-evidence | Valid 200 with one null slot versus deliberately corrupted response. Both hide all spans. |
| evidence-devanagari, evidence-emoji, invalid-grapheme | Isolated range cases, including an exact substring ending inside a Hindi letter. |
| foreign-review, foreign-playback | Another active session with grants must see 404 without side effects. |
| errors, retry-after | Error envelopes, local microphone denial, replay, conflict, limits, authorization and delay headers. |
