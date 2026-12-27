# Smriti AI data contract v0.4 — draft 2

27 December 2026 · Pending review and approval. Apply these changes to [v0.3 data](../data-contract.md).
[HTTP](api-contract.md) and [services](service-contract.md) use these exact names.
No PDF, photo, OCR, public sharing or file upload in this draft.

## Wire additions

All keys required. Types and nullability follow v0.3. Count Unicode scalar values after JSON
decoding, without trimming or normalization. Reject lone surrogates and Unicode category Cc
except tab, LF and CR in text. Reject U+2028 and U+2029 in titles. Reject all-whitespace strings (Unicode White_Space). The client submits LF for textarea line breaks.
Count with Array.from(value).length. Direct API CRLF counts as two. Preserve edges. Never interpret text as markup.

| Record | Fields |
|---|---|
| ChapterInput | client_request_id (v0.3 activity syntax), title (1–80 characters, single line), text (1–6,000 characters) |
| ChapterConsent | chapter_processing (boolean) |
| Library | books (LibraryEntry array), chapter_processing (boolean or null until answered), replaceable_ids (challenge ID array) |
| LibraryEntry | book (Book), kind ("sample" or "private"), bookmark (Bookmark or null), open_challenges (OpenChallenge array) |

Use v0.3 Book, Bookmark, OpenChallenge and ReviewSummary unchanged. List the selected book first,
then remaining books by most recent use, then ascending book_id (unused books last).
Include every referenced book. Use seed first for a new session. Sort active challenges by page and
replaceable_ids by ID. Include only open, eligible IDs from this list. Eligibility excludes
sample questions, graded questions and review successors. Busy state is checked on write.
At most five live private books per guest, excluding the sample. Duplicate titles are allowed.
One pasted chapter is one immutable book. A new action with identical content creates a new
book. Private language defaults to und when unknown. Preserve the page language for questions.
Only en feedback is enabled initially. If reliable generation in the source language with safe
English feedback is unavailable, allow reading and decline the question.

## Pages and evidence

Split the original string without normalization. Treat CRLF as one line ending, otherwise
CR or LF as one. Use Unicode White_Space for whitespace. Apply these rules in order.

1. End a segment after a run of . ! ? । or ॥ followed by zero or more closing quotes or
   brackets (Unicode Pe or Pf, ASCII single or double quote) then whitespace or EOF.
   Also break at a blank line including spaces or tabs, and before a new list item.
   Recognize optional spaces or tabs at line start then -, *, +, •, ‣, ▪ or one or more
   ASCII digits followed by . or ) and at least one space or tab. A list marker's period
   never ends a sentence. Keep the marker with the item.
2. Attach trailing whitespace to the preceding segment and initial whitespace to the first.
   Include remaining nonblank text at EOF. For segments above 1,200 code points, break at
   every internal line ending with these same whitespace rules. Never emit empty segments.
   Suppress any break inside a grapheme cluster.
3. Greedily pack consecutive whole segments up to 1,200 code points. Keep a longer single
   segment alone as a read-only page. If the last page has one segment and the previous
   page has more than two, move the previous page's last segment to the front of the last
   page only if it fits. Concatenation must reproduce the input exactly.

Private pages with at least two segments and at most 1,200 code points are eligible.
Number pages and segments starting at 1, restarting segment numbering on each page.
For each idea require inclusive integers 1 ≤ first_segment ≤ last_segment ≤ segment count,
covering one to three consecutive segments. Require two ordered ranges with the first ending
before the second starts. The server slices the original page from the start of the first
through the end of the last segment, removing only outer Unicode whitespace. Preserve internal
line endings and spacing. Require one exact occurrence on the page (count overlapping matches),
nonempty spans and grapheme boundaries. Store zero-based page-local code-point offsets, end
exclusive. Reject ambiguity or overlap. During grading inherit v0.3 nullable
evidence and all-or-hidden visibility rules. A compromised criterion or question is a hard failure.

## Permissions

Existing Consent and SessionInfo stay unchanged. The new purpose is opt-in per session.
Existing guests start with null chapter_processing. Null and false both deny processing.
This permission applies to private material only and gates these provider calls.

| Action | Required true settings for a private chapter |
|---|---|
| Save, read, delete, resume a prepared question or read saved feedback | none |
| Generate or replace a question | chapter_processing |
| Grade confirmed text | chapter_processing and text_assessment |
| Transcribe audio before attachment to any book | speech |
| Synthesize private feedback | chapter_processing and speech |

Transcription has no book reference and sends only audio. Disclose that spoken chapter content
can be included in the recording. Playback uses approved safe feedback and hint only. No title,
raw passage, answer or private identifier in synthesis. Withdrawal blocks new processing,
invalidates affected in-flight results and evicts affected speech cache entries. It does not
delete books, clear other permissions or reverse a completed external request.

## State and deletion

The seed edition stays shared and read-only. Every other book belongs to exactly one guest.
Partition by session before all reads and writes, including nested references, due lists, source
marks, attempts, playback and replays. Unknown, mismatched and foreign IDs yield the same 404.
Never expose owner IDs. No cross-session cache, search or content deduplication.

- Store one current question per private page and one open challenge per session per question.
  Different pages can remain open. One bookmark per book. Update last book on creation, deliberate
  page read, bookmark or challenge start/resume/replacement with a fresh activity ID. Startup
  restores and replays never switch it. Default to seed if missing or deleted. The splitter sets private Book.language and Page.language to und for this release. In Opening choose
  the most recently deliberately started/resumed still-open question across all books or null.
  Due items use the global v0.3 ordering and minimum date. Never infer their book from Opening.
- Replace only a private, current open question before its first saved grade, with no pending
  grade, prior attempts on that question, review parent or schedule. On success retire the old
  question and close its challenge. Create a new question ID, new idea IDs and a new challenge
  carrying forward source_viewed. Reject reuse of the same question text. The old ID cannot
  grade again. A failed replacement changes none of these records. A newly prepared question
  uses the same replacement eligibility. This restriction protects earlier review dates and
  prevents a replacement from clearing assistance.
- Preserve the v0.3 due, uncertain, partial, assisted and complete transitions for each question.
  Keep exactly two ordered ideas with stable IDs across retries and reviews. Generate a new
  question only for initial practice or an explicit eligible replacement.
- Atomically remove the private book and all children on owner deletion, including pages,
  questions, ideas, open and retired challenges, evidence, attempts, feedback, reviews, bookmark,
  claims, content-bearing replay records and related voice cache/receipts. Clear last-book
  pointer if applicable. Never resurrect on late success. Retain only content-free consumed
  action IDs needed to prevent replay until session expiry, plus usage counters. Unlinked
  transcription cache is purged for the guest on book deletion. Preserve other books and
  the shared sample. Free the chapter slot immediately. Delete all guest data on session deletion
  or expiry, including consumed IDs and guest usage. Anonymous app totals survive deletion.
- Apply the v0.3 14-day inactivity clock. No new renewal for listing, polling, failures,
  cached results, stale writes, provider dispatch or mere generation completion outside a
  successful deliberate request. No raw chapter text, title or provider payload in logs.

## Examples

[Draft scenarios](../fixtures/v0.4/scenarios.json) are synthetic. Steps run in order from setup. Each independent case starts immediately after its named after step, then applies its setup. dispatches counts new mock calls for that step. Null request or response represents an empty body. Compare error codes and retry flags, not exact error prose. For padding_bytes append that many ASCII spaces to compact UTF-8 JSON before sending. Only request and
response are HTTP bodies. IDs, headers, setup, expected state and provider counts are test
metadata. Never use these as live results. The approved v0.3 fixtures remain baseline regressions.
