# v0.10 · Printed pages from scanned PDFs

Approved by Shyam Yadav on 28 December 2026 (CL-197 P1–P9, CL-198,
CL-199, CX-192). Extends v0.9. Initial browser scope is scanned PDFs only
(CL-200). The existing editable import screen is the only path to saving a book.

1. POST /api/v1/scans/pages?language=<v0.8 tag> requires X-Activity-ID and
   an active guest session. Send one raw image/jpeg body up to 3 MiB.
   The browser rasterizes a selected page without the original file metadata.
2. Return 200 with `{"text": string, "left_out": integer}`. Empty text is valid.
   `await services.scans.read_page(ctx, language, image)` returns ScanPage.
3. One Document AI Parse job per page (sarvam-vision-v1). POST to
   https://api.sarvam.ai/doc-ai/v1/job/parse with api-subscription-key and an
   Idempotency-Key derived from session, activity, language and JPEG bytes.
   Multipart fields: file (generic page.jpg), language (tag-IN, Odia od-IN),
   output_format json, content_type printed. Poll GET /doc-ai/v1/job/{id}/status
   about once a second, then GET /doc-ai/v1/job/{id}/results. Never forward a
   student identifier, book name, source filename or page number as metadata.
4. Keep only printed titles, paragraphs, lists and quotes in reading_order.
   Count omitted blocks including headers, footers, footnotes, page numbers,
   formulas, tables, images, their descriptions and unknown tags. Never use
   a picture description as book text.
5. No stored scan content, job links or provider payloads. Never log them.
   Discard source_file.url. Schema stays at 5. Standard session activity
   and daily usage accounting apply.
6. Reserve one request against both quotas before sending, including on
   timeout. Polling and retrieval use no additional units. The browser
   limits each selection to ten pages.
7. Require a deliberate confirmation for every selection, identifying pages,
   requests and potential provider retention. Never persist a scan permission.
8. SessionInfo.scans is true only with both SMRITI_LIVE_SCANS=1 and
   SMRITI_LIVE_CHAPTERS=1 outside practice. Default off. Hide unavailable
   controls, including for older sessions lacking this field.
9. One 20-second deadline includes upload, polls and retrieval. No automatic
   retries. Use a fresh activity ID for each deliberate new attempt.
   Errors: 413 image_too_large, 504 scan_timeout (retryable), and existing
   unsupported_media, invalid_input, rate_limited, unavailable and session
   or activity errors. Only a successful scan renews the session.
