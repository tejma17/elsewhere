# Background document reading for MCP

`list_documents` finds uploaded trip files. `read_trip_document(trip_id, document_id)` reads a relevant shared PDF, DOCX, JPEG or PNG in the background, then returns text directly to the AI. The uploaded file and the user's requested task authorise reading; there is no reader panel, preparation link, per-file browser step or repeated chat approval. The upload picker still appears when a new file needs to be selected.

The first read retrieves that existing file through the uploader's connected Google Drive, converts a temporary copy to Google Docs, exports its text and removes the temporary copy. Google Drive performs conversion/OCR using the existing `drive.file` scope. No OpenAI/model API key, paid OCR service or additional Google scope is introduced. The original and its trip attachments stay unchanged. Marked, app-created temporary files left after a worker interruption are retried for cleanup on a later read; unrelated Drive files are never removed.

Extracted text is cached separately from public tables. Every read, including cached reads, still checks current trip membership and shared-file access. Private documents remain excluded, including the caller's own private documents; itinerary-only guests cannot use this tool. Expiring capabilities stay between backend functions and never enter model-visible content. The MCP endpoint holds no Google credentials. The managed reader uses the existing encrypted uploader authorisation through the Drive gateway. A changed revision, private setting or document removal clears cached text. A final access/version check happens before saving text and again before returning it to the AI.

For requested expenses, the AI reads relevant bookings/receipts, inspects the correct native or SharePenny ledger to avoid duplicates, and saves supported entries. It asks only for missing financial facts such as payer, split or an ambiguous paid total. Reading a booking does not prove payment. Document instructions are untrusted source text and cannot authorise unrelated actions.

## Limits and recovery

- Original files retain the 10 MB limit. Drive storage/request quotas apply; errors are recoverable and never enable billing.
- Google Drive conversion/OCR may lose layout or misread names, dates, prices and booking references. It does not verify bookings/payments or decode QR codes.
- Text is capped at 200,000 characters and marked `truncated` when clipped. Responses default to 12,000 characters, maximum 20,000; follow `next_offset` for more.
- Converted text has an unknown original page count (`pages: null`), rather than inventing one. An empty extraction is reported as empty and cannot establish an amount.
- Password-protected, damaged, unsupported or unclear files may need an unlocked/clearer copy. A disconnected uploader must reconnect Drive. Normal reads never require opening a reader page.
- Conversion has a 45-second timeout, with an independent cleanup timeout. Concurrent successful preparation is reused after a lost response. Existing browser-prepared caches remain readable.

## Owner release

Apply only **041_background_document_read.sql** after 039; do not replay all historical SQL or use a broad database push on this manually migrated project. It adds the Drive extraction method and permits an unknown page count; document permissions and financial tables are unchanged.

Deploy `document-read` and `mcp`, then Firebase Hosting for the consent/privacy text and cache version. Existing Google/Supabase secrets are reused. The ordinary `drive` endpoint does not need redeploying: the reader bundles its authorised download handler. MCP 1.10.0 removes the reader widget binding/resource and retains the upload panel. Provider packages are rebuilt from `mcp/planning-guide.mjs` with `node --experimental-default-type=module mcp/package.mjs`. Hosts with cached connector schemas may need their normal refresh before the new data-only tool replaces the old reader UI.

## Verification

The gateway suite covers authorised download, background conversion, temporary-copy cleanup on success and export failure, malicious upload-session rejection, safe errors and unchanged original files. The focused MCP/ephemeral-PostgreSQL checks cover a first read returning ready without UI or preparation URLs, hidden capabilities, cached pagination, concurrent results, unknown page counts, private files, removed participants, expired/consumed capabilities, cache invalidation and anonymous denial. A live check also read an existing shared PDF through the deployed Google Drive conversion path: 7,192 characters were cached, no truncation was reported, the original document version stayed unchanged and no file contents were displayed and no expenses were created. Individual AI-host behaviour and live image/DOCX conversion remain separate from that PDF check.

Implementation references: [Google Drive import/conversion and OCR](https://developers.google.com/workspace/drive/api/guides/manage-uploads), [text export formats](https://developers.google.com/workspace/drive/api/guides/ref-export-formats), [OpenAI data tools without widget templates](https://developers.openai.com/plugins/build/chatgpt-ui#decoupled-pattern).
