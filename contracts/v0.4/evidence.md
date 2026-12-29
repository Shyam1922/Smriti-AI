# Evidence selection for Sarvam question replies

Approved 29 December 2026 (CL-211 F1–F4, D35, CL-212 S1, D36, CL-240 Q1, D37
and CL-245 Q2, D38). This amends
[Pages and evidence](data-contract.md#pages-and-evidence) for new Sarvam replies only.

Ask for the page language first, then two ideas. The page's dominant
script guides the language instruction. Each idea includes a copied `quote`
after `last_segment`, then a `question`, then a plain-language `criterion`
that answers that question using the page. Collapse whitespace
before checking the quote's 1–400 character limit. Use it only to locate
evidence. Never store it, log it or send the field to Prism. Mark against the
criterion and the verified source excerpt. Existing saved questions need no quote.

Only for a question reply with `finish_reason` equal to `length` and a final
`]` followed by whitespace, trim that whitespace and append one `}`.
Require the usual JSON and schema checks, including two complete ideas.
Reject all other truncated replies.

For each idea, first check Sarvam's original range. Keep it without searching
if it spans one to three consecutive segments entirely on the page and contains
at least 70% of the distinct quote words, measured with `tokens()`.

Otherwise score every run of one to three consecutive page segments by
the fraction of distinct quote words found in the run.
Break ties by fewer segments, then fewer distinct words, then containment
in the provider's original range. Keep the earliest remaining tie.
At 70% or higher use the winning run. Otherwise retain the original numbers.

If the remaining range is entirely on the page but longer than three segments,
choose the one to three consecutive segments inside it sharing the most
distinct words with the criterion. Prefer shorter runs, then earlier ones.
Require at least three shared words or leave the invalid range for rejection.

Use `FALLBACK_HI` when the Hindi hint lacks a Devanagari letter. Reject two
questions identical after `tokens()` with `repeated_question`.
Reject with `repeated_criterion` if an idea's own question already contains
at least 80% of the distinct words in its criterion, using `tokens()`.
Sort the question parts by the resulting ranges and apply the existing
`ranges()` checks. Only on `evidence_leaked`, narrow each range once to
the shortest run within it retaining the same number of distinct quote words.
Prefer the earliest tied run. Apply the usual range and source checks.
Overlap, ambiguous excerpts and remaining leakage still fail with
`no_question`. One generation request with
`max_tokens` 1400. No retry or changes to routes, storage, quotas or practice mode.
