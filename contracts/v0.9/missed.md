# v0.9 · What you missed

Approved by Shyam Yadav on 28 December 2026 (CL-186 S1–S7, CX-185).
Extends v0.8. No new grading.

1. For each question use the student's latest saved attempt. Include only
   missing and contradicted ideas. Omit uncertain and covered ideas. A later
   correction removes the idea even if the timestamps tie.
2. GET /api/v1/books adds an integer `missed` to each LibraryEntry, zero when
   empty. The count exposes no additional questions, answers or book text.
3. POST /api/v1/books/{book_id}/missed requires X-Activity-ID and a JSON body
   `{"language": tag}` using the v0.8 tags. Unknown language gives 422.
   Return 404 for absent or foreign books. The sample is accessible.
   Service: `await services.books.open_missed(ctx, book_id, language) -> Missed`.
   A 200 reply has this shape (type notation):

       {book_id, items: [{page, question, question_language,
         ideas: [{idea_id, status, evidence}]}],
         summary: string | null, summary_language: tag | null}

   Use page order, then idea order. Check evidence against the page as in
   feedback and use null when unverifiable. Empty lists use [].
4. Opening this view counts as opening the book. In the transaction obtaining
   the list mark each listed open question as source viewed. D12 applies to
   subsequent answers. The client warns the student before opening.
5. Request two to five short sentences explaining only missed ideas in the
   requested language. Send at most the first 12 verified missed excerpts
   in page order as untrusted data. Never send answers, names, titles or
   questions. Use one gemma4 POST /v2/chat/completions with marking permissions,
   reserve usage immediately before dispatch, 20 seconds total, no retry.
6. Cache the summary per session, book, exact ordered list and language.
   Reuse without another request. Delete with the book or session.
7. Keep the list available on quota, permission, timeout or provider failure,
   or in practice mode. Both summary fields are null when unavailable.
   Accept only printable trimmed text of 1–1,200 code points with more than
   half its letters in the target script. Content quality needs human review.
