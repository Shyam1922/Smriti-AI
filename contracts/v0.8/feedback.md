# v0.8 · Feedback in ten Indian languages

Approved 28 December 2026 by Shyam Yadav (CL-183, CX-183).
This amends v0.7. All other rules, including consent and scheduling, remain in effect.

1. Advertise `["en","hi","bn","gu","kn","ml","mr","or","pa","ta","te"]` in that order.
   The client derives the offered BCP 47 tag from submitted text as in v0.7.
   Reject unknown tags with 422 before reserving usage. Use the tag plus `-IN`
   for Translate and Bulbul, except public Odia `or` maps to `od-IN`.
2. Preserve English and Hindi wording, hint_hi, generation requests and stored
   question format. There is no additional rollback constraint on questions.
3. For the nine added languages use the approved fixed text in
   `backend/app/intelligence/feedback_words.py`. Emit statuses in page order
   without model labels. Complete has no hint. Uncertainty uses the local clarification.
   Partial sample answers use the first uncovered idea's local sample hint.
4. For partial personal-book answers in the nine added languages, translate
   the first uncovered idea's stored English hint once. Send only the hint as
   input to POST https://api.sarvam.ai/translate with api-subscription-key,
   source_language_code en-IN, target_language_code as above, model mayura:v1
   and mode formal. Never include answer, page or question. No retries or redirects.
5. After Prism, within the original claim and 20-second deadline, recheck
   permission, chapter revision and claim and reserve one additional request
   in a write transaction immediately before dispatch. Allow at most six seconds.
6. Accept translated_text only when trimmed length is 1–400 Unicode code points,
   printable, with strictly more than half its letters in the target script.
   Use the local fallback on limits, timeouts, errors or invalid output. Preserve
   the marks. Revocation, changed chapter or lost claim still invalidates the answer.
7. Save final feedback once. Replay returns it unchanged with no translation.
   Practice uses the local fallback without translation.
8. Bulbul v3 speaks the saved messages and hint in the saved language.
   Existing speech consent and usage limits apply.
