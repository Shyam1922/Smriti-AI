# v0.11 · Reveal an answer

Approved by Shyam Yadav on 29 December 2026 (CL-248 A1, D39, CX-205).
Extends v0.10 for the sample book and private books, including practice mode.

1. POST `/api/v1/challenges/{challenge_id}/answer` with an active guest
   session, required `X-Activity-ID` and an empty JSON object `{}`.
   Call `await services.challenges.reveal_answer(ctx, challenge_id) -> Answer`.
   Return 200 with `{challenge_id, ideas: [{idea_id, answer, evidence}]}`.
   Return exactly two ideas in source order. Each answer is the stored
   criterion. Use feedback's verified `{page, start, end, excerpt}` or
   `null` for each unverifiable span. Only this reply exposes the criteria.
2. Apply the usual session, activity and ownership checks. Unknown, deleted
   and foreign challenges return 404 `not_found`. A pending check or page
   replacement blocks a new reveal with 409 `in_progress`. Read the answer,
   mark an open challenge `source_viewed` and renew the session in one
   transaction. A closed challenge can be read without renewal or changes
   to its state, grade or schedule.
3. Keep the question open. Create no submission, attempt, mark, review date
   or missed idea. A later correct answer follows the existing assisted
   schedule of ten minutes. Revealing alone never advances the question.
4. Use the shared activity namespace. Replay a successful activity for the
   same owned challenge without renewing again. Conflicting reuse returns
   409 `request_conflict`. No consent, provider call, daily quota or migration
   is needed. Other replies and the rules for requesting another question
   are unchanged.
