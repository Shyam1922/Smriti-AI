# Evidence selection for Sarvam question replies

Approved 29 December 2026 (CL-211 F1–F4, D35 and CL-212 S1, D36). This amends
[Pages and evidence](data-contract.md#pages-and-evidence) for new Sarvam replies only.

For each idea, first check Sarvam's original range. Keep it without searching
if it spans one to three consecutive segments entirely on the page and contains
at least 70% of the distinct criterion words, measured with `tokens()`.

Otherwise score every run of one to three consecutive page segments by
the fraction of distinct criterion words found in the run.
Break ties by fewer segments, then fewer distinct words, then containment
in the provider's original range. Keep the earliest remaining tie.
At 70% or higher use the winning run. Otherwise retain the original numbers.

Sort the question parts by the resulting ranges and apply the existing
`ranges()` and source checks unchanged. Overlap, ambiguous excerpts and
answer leakage still fail with `no_question`. No extra request or changes
to the prompt, request format, routes, storage, limits or practice mode.
