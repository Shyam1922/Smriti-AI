# v0.7 · Feedback in the answer language

Approved 27 December 2026 by Shyam Yadav. CX-177 with CL-163 R1–R3.
This amends v0.6 and inherited contracts. All other rules remain in force.

## API point 6 and data contract language selection

Sessions advertise `["en", "hi"]`. For each intentional submission the client uses
the submitted text, including any corrected transcript. Send `feedback_language`
as `hi` for detected Hindi or Hinglish if offered, otherwise `en`. The book and
speech detector do not decide this. An older page offering only English keeps
sending English. Keep question, transcript and evidence in their original form.

Freeze the tag with the request ID. Replay returns the saved feedback verbatim,
including older English responses. Changed input under the same ID remains a
conflict. Reject an unsupported tag on a new attempt with 422 invalid_input
before grading or reserving provider usage. No new public fields or routes.

## Service amendments to v0.4

R1. In the same generation call request both the English hint and `hint_hi`
for each idea. Require 1–160 Unicode code points and at least one Devanagari
letter in the Hindi hint. Apply the same text and leakage checks against both
ideas. Reject invalid replies as no_question without retry. Only stored questions
may omit it. For those, or as the practice fallback, use “सवाल का जो हिस्सा छूट गया है, उसके बारे में फिर से सोचिए।”

R2. Keep English rendering unchanged. For Hindi use the same fixed messages for
sample and personal books, in page order, without inserting a model label.

| Status | Message |
|---|---|
| covered | आपने यह बात सही बताई। |
| missing | यह बात आपके जवाब में नहीं है। |
| contradicted | यह बात आपके पेज से मेल नहीं खाती। |
| uncertain | यह बात साफ़ नहीं है। |

Complete has no hint. Uncertainty overrides partial with “क्या आप इस हिस्से को दूसरे शब्दों में समझा सकते हैं?”
For partial use the first uncovered idea's Hindi hint. For the sample use
“बीज रखे रहने के दौरान उनमें क्या बदलाव आ सकता है?” for storage and
“कर्मचारियों को कैसे पता चलता है कि रखे हुए बीज अभी भी काम के हैं?” for germination.

Persist Feedback.language. Speak only saved messages and any hint with Bulbul v3,
using hi-IN for hi and en-IN for en. Consent, limits and scheduling stay unchanged.

R3. Version 9bf500f rejects extra stored fields. Rolling back to it prevents
grading questions containing hint_hi until the compatible server is restored.
Keep stored questions and their integrity bindings intact.
