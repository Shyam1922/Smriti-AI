# v0.12 · Hear the question

Approved by Shyam Yadav on 29 December 2026 (CL-252 L1, D40, CX-207).
L2 amends items 3 and 4 on the same date (CL-257, D41, CX-209).
L3 amends item 3 on the same date (CL-258, D42, CX-211).
Extends v0.11 for open and closed questions in sample and private books.

1. POST `/api/v1/challenges/{challenge_id}/listen` requires an active guest,
   `X-Activity-ID` and exactly `{"language":"hi"}` with any one of
   `en, hi, bn, gu, kn, ml, mr, or, pa, ta, te`. Reject other tags with
   422 `invalid_input`. Unknown, deleted or foreign challenges give 404
   `not_found`. Call `await services.speech.read_question(ctx, challenge_id, language)`.
   Return 200 `SpokenQuestion` with exactly `{challenge_id, language, question, audio}`.
   Return the requested tag and the exact text sent to speech. Audio is plain
   base64 of an audible WAV file without a data URL prefix. Hide it from repr.
2. Require speech permission, independent of text assessment. Private books
   also require chapter permission and both live speech and chapter switches.
   Recheck ownership and permissions before dispatch, between calls and
   before delivery. Missing consent gives 403 `consent_required`. Practice
   and unconfigured speech give 503 `unavailable`.
3. Same language uses the stored question and one Bulbul v3 request.
   Otherwise reserve two units together against both daily quotas before
   one `gemma4` request to `/v2/chat/completions` followed by Bulbul v3.
   Use `stream: false`, `max_tokens: 400`, the CL-257 system instructions
   with the English target language name and `json.dumps(question, ensure_ascii=False)`
   as the only user content to preserve the original script.
   Omit the source tag. Hints still use Mayura.
   Map Bulbul tags as in v0.8, including `or` to `od-IN`.
   Never include criteria, hints or page text in requests or replies.
4. Allow 15 seconds total, at most six for translation. Require exactly
   one choice with `finish_reason` equal to `stop`, an assistant message,
   no refusal and no tool calls. Require 1–900
   printable characters after trimming and a strict majority of letters in
   the target script as in v0.8. When the original has any `?` characters,
   require exactly the same count in the translation. Failure gives 503 `unavailable`
   without speech or fallback. No automatic retry or partial response.
5. Success renews the session once. Replay the same activity, challenge and
   language from the voice cache for 60 seconds without renewal or charge.
   Conflicting reuse, expired or unavailable successful replay gives
   409 `request_conflict`. Pending duplicates give 409 `in_progress`.
   Keep no audio or translation in persistent storage. No schema migration,
   source reveal, submission, grade, review or missed-idea change.
