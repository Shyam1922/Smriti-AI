# Contract v0.6: long spoken answers

Status: written by Claude on 27 December 2026 at Shyam's request. Codex still has to review it.

It changes only the size of an answer. Everything else stays as approved in v0.3, v0.4 and v0.5, whose files are not edited.

| Where | Before | v0.6 |
|---|---|---|
| data-contract.md, AttemptInput.answer | up to 2,000 characters | up to 10,000 characters |
| Largest JSON body, except for `POST /books` | 64 KiB (65,536 bytes) | 128 KiB (131,072 bytes) |

It replaces the `answer_limit` case in the [v0.3 errors](../fixtures/v0.3/errors.json): 10,001 characters now get 422 `invalid_input`, and 2,001 are allowed.

How the app uses the existing routes for a long recording:

- The student records without a limit on the screen. For safety, a recording stops by itself after 10 minutes.
- After Stop, the browser cuts the sound into parts of at most 30 seconds, at quiet moments, and leaves out silent parts.
- Each part is its own `POST /speech/transcribe` with its own activity ID, up to three at a time. Each part counts as one of the day's requests. If one fails, only the missing parts are sent again.
- When a daily limit is reached or voice is switched off partway, the words that arrived go into the box with … at each gap. They aren't checked until the student presses **Check answer**.
- One student has 20 requests a day by default, so about 9 minutes of speech without a pause uses nearly all of them. The daily limits come first, and the app doesn't promise 10 minutes.
- The words are joined and sent to `POST /attempts` at once. Before, the student corrected them first. Now they can fix them after the feedback and check again, as long as another try is allowed. After a complete answer there is nothing left to fix.
- Without permission to check answers, the words wait in the box and the app asks first.

Unchanged on purpose: at most 60 seconds and 5 MiB for one recording that is sent, 2,000 characters for its transcript, and every daily limit.
