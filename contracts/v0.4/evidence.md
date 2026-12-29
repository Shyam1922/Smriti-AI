# Evidence selection for Sarvam question replies

Approved 29 December 2026 (CL-211 F1–F4, D35, CL-212 S1, D36 and CL-240 Q1, D37). This amends
[Pages and evidence](data-contract.md#pages-and-evidence) for new Sarvam replies only.

Q1 asks for the page language first, then two ideas. The page's dominant
script guides the language instruction. Each idea includes a copied `quote`
between `last_segment` and the plain-language `criterion`. Collapse whitespace
before checking the quote's 1–400 character limit. Use it only to locate
evidence. Never store it, log it or send the field to Prism. Mark against the
criterion and the verified source excerpt. Existing saved questions need no quote.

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
Sort the question parts by the resulting ranges and apply the existing
`ranges()` and source checks unchanged. Overlap, ambiguous excerpts and
answer leakage still fail with `no_question`. One generation request with
`max_tokens` 1400. No retry or changes to routes, storage, quotas or practice mode.
