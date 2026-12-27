# Contract v0.5: a whole book

Status: written by Claude and approved by Shyam on 27 December 2026. Codex was offline and still has to review it.

It changes only the size of an added book. Everything else stays as approved in v0.4, whose files are not edited.

| Where in v0.4 | v0.4 | v0.5 |
|---|---|---|
| data-contract.md, ChapterInput.text | 1–6,000 characters | 1–600,000 characters |
| api-contract.md, POST /books | JSON body up to 96 KiB (98,304 bytes) | JSON body up to 4 MiB (4,194,304 bytes) |
| service-contract.md, limit checks | 6,000 and 6,001 characters | 600,000 and 600,001 characters |

Unchanged on purpose:

- 5 books for each student, 80 characters for a title, and the same characters are refused.
- The server splits the text. A page is at most 1,200 characters unless one sentence alone is longer. A question uses one page, so Sarvam receives no more text than before.
- The daily and session limits for questions, checks and voice.

PDF files: the student's own browser reads the text. The file is never sent, stored or logged, so the server has no upload route. It receives only `title` and `text`, as for pasted text.

Escaped text: 600,000 characters always fit in 4 MiB as UTF-8, which the app sends. Hindi and English also fit when every character is escaped (`\uXXXX`, 6 bytes). Only text made almost entirely of escaped emoji (12 bytes each) is larger, and gets 413 `body_too_large`.

Example: [oversize](../fixtures/v0.5/scenarios.json) replaces the v0.4 case with the same name.
