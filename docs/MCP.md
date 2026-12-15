# elsewhere MCP connector

One authenticated Streamable HTTP endpoint serves ChatGPT, Claude, Gemini and other compatible hosts. Firebase still serves a static website; Supabase Edge Functions runs the connector. No paid model API, user API key, Node application or website build pipeline is needed. Node is used only for development checks.

This is the **user-facing elsewhere connector**, not Supabase's developer MCP. Never give end users a database-administration MCP or give an AI your Supabase management/service-role key.

## Available tools

| Area | Tools |
| --- | --- |
| Trips | `list_trips`, `get_trip`, `create_trip`, `update_trip` (including archive/restore) |
| Plans | `import_itinerary`, `save_place`, `update_place_location`, `save_stop`, `move_stop`, `mark_visited`, `save_day`, `save_transport` |
| Planning workflow & context | `plan_trip`, `get_planning_guide`, `save_trip_context` |
| Checklist | `get_checklist`, `save_checklist`, `reorder_checklist`; `import_itinerary` accepts new tasks atomically |
| Expenses | `get_expenses`, `save_expense`, `record_settlement`, `get_balances`, `get_spending_summary`, `get_expense_history` |
| Documents | `list_documents`, `link_documents`, `upload_document`, UI-only `begin_document_upload` |
| People | `get_invitation`, `join_trip`, `review_join_request` |
| Recovery | `get_request_status`, `prepare_removal` |

`prepare_removal` prepares a 15-minute **browser review**, not an executed deletion. It supports record removal/restoration, settlement reversal/restoration, trip deletion, bulk resets, leaving, and invitation rotation/disable. Only its owner can confirm with their normal website session. Delegated OAuth tokens cannot call the confirmation RPC. Intervening shared edits invalidate the review. Repeating a completed confirmation is safe.

### Edit existing trips and avoid repeated chat approvals (1.2.2)

A clear user request authorizes the requested routine edits. The server and bundled guides tell the AI to read current details and apply those edits without asking for a second chat approval per tool. The AI connection page offers **Edit an existing trip** and **Plan a new trip** starter prompts. Copying a prompt does not send it to an AI or change a trip.

For an existing trip, use `list_trips`/`get_trip`, then keep its IDs: `update_trip` for trip details, `save_place` + `place_id` for a saved place, `save_stop` + `entry_id` for a visit/stay, `move_stop` for date/order changes, `save_transport` + `transport_id` for a journey, and `save_day` for day notes. Expense corrections use `get_expenses` then `save_expense` + `expense_id`. `get_trip` includes a compact editing reference. Omit unrelated fields; when adding to notes/tags, merge existing values. Never delete/recreate a trip or clear/reimport its existing stops to revise a plan. Existing people, documents, finances, pins and unaffected records stay in place. Versions and retry receipts still protect collaboration.

**Host permission dialogs are separate.** MCP has no server switch that globally turns off another app's approvals. Write tools remain honestly marked as writes, and consequential tools keep their annotations and browser reviews. ChatGPT lets a user remember a tool approval for the conversation; a new conversation or a refreshed one may ask again. [Official OpenAI documentation](https://developers.openai.com/api/docs/guides/custom-mcp-server).

For a registered Gemini app, the owner can review each tool's **User confirmation required** setting in Google Connected Console; destructive annotations preselect it. This setting is distinct from a personal Custom App connection. Keep required consequential-action confirmations and do not relabel writes as read-only. [Google confirmation settings](https://developers.google.com/connected-apps/gpc/perform-the-steps). After deployment, refresh the connection's tool schemas/server instructions (or reconnect) and start a new chat so cached guidance is replaced.

Not exposed: generic SQL/RPC/HTTP execution, provider credentials, account security/profile changes, Drive authorization, downloading file bytes, uploading arbitrary URLs or payment processing. Upload and preview files on the website. AI imports and save_place accept sourced lat/lng pairs for map pins; the connector validates their bounds and never fabricates them. Private document metadata is excluded unless the person requests their own private references.

## One-time owner setup

The connector exposes narrowly scoped tools for planning and managing trips. For the bundled planning skills, destination themes, provider-specific ZIPs and review materials, see [MCP_PUBLISHING.md](MCP_PUBLISHING.md). Apply migration **020_trip_context.sql** after **019_mcp.sql** before deploying this connector version. The website reads the bounded destination profile and research brief; older trips keep the existing notebook appearance.

Normal travellers do not perform these steps. Building/deploying does not automatically publish an AI marketplace listing.

1. After migrations through 018, apply [019_mcp.sql](../supabase/migrations/019_mcp.sql) if it is not installed, then [020_trip_context.sql](../supabase/migrations/020_trip_context.sql). They add private receipts, review requests, a tool-call rate limit and bounded trip context without deleting existing trip data. Do not replay installed migrations.
2. In **Authentication → OAuth Server**, enable Supabase's OAuth 2.1 server and dynamic client registration. Set its authorization path to `/ai/consent`. The Auth Site URL must be your production website origin. This is separate from your existing Google provider configuration.
3. Use asymmetric JWT signing (ES256/RS256), required by Supabase's MCP middleware. If still using HS256, follow the supported signing-key rotation process; do not abruptly remove a key signing existing sessions.
4. In Authentication → URL Configuration, add the narrowly scoped redirect pattern `https://elsewhere.web.app/ai/**` (replace the origin if different). This permits the consent/review/account pages, including their request query parameters, to receive Google sign-in. Retain existing callback entries. Google Cloud's redirect URI remains Supabase's existing `/auth/v1/callback`.
5. Deploy Firebase Hosting with the standalone account pages. Firebase's `cleanUrls` setting serves `/ai/connections`, `/ai/consent`, `/ai/review` and `/ai/upload` from the static HTML files and redirects old `.html` links. They need no custom server, reuse the existing Google account and scrub Google provider tokens from persistent session storage. Deploy Hosting before updating MCP links to these clean routes.
6. Configure the public URLs from [environment.example](../mcp/environment.example). `MCP_RESOURCE_URL` must be the full public endpoint without a trailing slash. Set these via the Edge Function secrets dashboard, or `supabase secrets set --env-file PATH_TO_YOUR_LOCAL_ENV_FILE`. No new AI or Google key is required; the runtime provides its normal Supabase client settings.
7. Deploy only the new function:

   ```sh
   supabase functions deploy mcp --project-ref YOUR_PROJECT_REF --no-verify-jwt
   ```

   `[functions.mcp] verify_jwt=false` allows public OAuth discovery. The official middleware **still authenticates every data/tool request**. Do not remove it or use an unauthenticated example server.

Endpoint: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/mcp`.

Discovery: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/mcp/oauth-protected-resource`. The metadata must advertise the exact endpoint and issuer `https://YOUR_PROJECT_REF.supabase.co/auth/v1`. The issuer is not Google's OAuth URL. Custom domains require the same explicit canonical configuration.

The SDK versions are pinned in `index.ts`: MCP server 2.4.0, Zod 4.3.6, Supabase server 1.9.2, middleware 1.0.0. Update deliberately after compatibility checks. The official SDK handles protocol negotiation and transport; there are no model-provider API calls.

## Owner pilot and mobile distribution

Use a separate sample account and trip. An unauthenticated tool call must return 401 and OAuth discovery. Connect through MCP Inspector, sign in with Google, inspect consent and try a sample trip/plan/expense. Check the result in the website, then retry the same request ID and verify one record. A non-member must not read/update it; private files must be hidden by default; only settlement parties can prepare reversals. An AI token must not confirm a browser review.

- **Claude:** add the remote endpoint under Connectors for the pilot and complete OAuth. Use the same connection on supported mobile clients. Submit the remote connector to Claude's directory for public distribution; its developer portal currently requires a paid Claude plan.
- **ChatGPT:** connect a personal MCP plugin for owner testing. Public directory review is separate and needs reviewer access, privacy/support URLs and test cases. A published remote plugin can work on supported mobile accounts; do not mark it desktop-only.
- **Gemini:** connect through Custom Connected Apps where available, or register through Google's Connected Apps Platform for publication. The custom route currently has US/personal-account/English restrictions. Hosting does not bypass provider availability.

The public-user path should be **directory listing → Connect → Google sign-in → consent**. [client-config.example.json](../mcp/client-config.example.json) is for developer clients, not mandatory traveller setup. Listing approvals/links must be obtained separately. The server cannot install itself into anyone's AI account.

### Planning starts with questions (connector 1.2)

`plan_trip` is a read-only discovery tool for new plans and substantial replans. It accepts only known trip facts and returns at most three missing questions per turn: dates OR trip length, party, travel origin/return, budget/comfort/pace, booked or needed stays, food and interests. Known facts are reused; flexible dates, undecided choices, explicitly skipped/out-of-scope details and a user-requested assumptions-based draft are supported. It does not create a trip, save preferences or read conversation history. An explicitly selected existing trip is read through membership checks to reuse its destination/calendar. A finalized plan needing only export bypasses discovery.

The concise discovery requirement is also in the MCP initialization instructions. The full research/planning prompt is returned after discovery, with `get_planning_guide` retained for direct access. This addresses the earlier design where Gemini could skip an optional guide tool. A host still controls tool selection and model responses; tagging the app is not a guarantee that it followed the workflow.

After an owner deploys version 1.2, refresh a custom connection's schema using **Gemini Developer Mode → Tool Schemas → Sync schema**, or reconnect the custom app, and start a new chat. Verify that `plan_trip` appears and a request such as “@elsewhere help me plan a trip to Dalhousie” produces questions before a detailed plan. The Developer Mode event log can confirm the tool used; never paste private chat logs or tokens into a bug report. For a registered/published app, create a new Connected Console version and sync/review its tools and instructions rather than changing an approved schema silently. [Google schema and instructions guidance](https://developers.google.com/connected-apps/mcp/server-optimization) · [Developer Mode](https://developers.google.com/connected-apps/mcp/dev-mode).

### Photo covers (connector 1.2.1)

New `create_trip` calls automatically search Wikimedia Commons using the destination and save a suitable free landscape photo as the trip's `banner` in the same atomic trip write. The existing website displays it on the trip card and full-width heading, with its source, photographer and license credits. This uses the website's existing search/parser and database cover validation; there is no extra account, API key, upload, paid service or migration. The optional lookup has a bounded cache and a short timeout. Failure/no suitable photo still saves the trip with its illustration and returns an explanatory cover status. Retries with the same operation ID reuse the receipt without repeating search or creation.

Optional `cover_keyword` refines the destination search; `cover_mode: "illustration"` opts out. To replace an existing cover, use `update_trip` with a fresh version and an explicit cover keyword or photo mode; illustration mode removes its photo. Unrelated edits preserve the cover, and a failed replacement keeps the existing one. `get_trip`/`list_trips` now include stored banner metadata; no uploaded file bytes or Drive credentials are exposed. A receipt retry may omit optional photo-search commentary; read the trip to inspect its current banner. Only public destination keywords are sent to Wikimedia, with a descriptive server User-Agent. Arbitrary image URLs are not accepted as tool parameters.

The destination color theme in `destination_profile` and the photo cover are separate settings. Existing trips are not retroactively overwritten. For a custom Gemini connection, refresh its schema for the optional cover controls; automatic photos on new trips also work with the older `create_trip` argument list. Published app schemas still require the provider's version/sync process.

Suggested listing: **elsewhere — Trips, plans & shared expenses**. Description: “Save an agreed AI itinerary straight to your travel journal. Organize days, stays, transport and documents, split costs, and see who owes whom. Uses your trip permissions; deletions and reversals need your confirmation in elsewhere.”

## Correctness and access

- Each intended mutation needs one operation UUID. After a lost response, check `get_request_status` and retry the **same ID and arguments**. Receipts compare the original tool input, so a retry after a version change does not create duplicates. Reusing an ID for different details fails.
- Imports append existing plans, keep the trip calendar and preserve overflow in Ideas. Dates can be omitted in favour of day numbers. Website parser limits apply: up to 30,000 characters and 500 stops. Stays/journeys are separate; existing plans are never silently replaced.
- Amounts are decimal strings in selected trip currency. Shared domain functions handle integer minor units, exact/percentage/equal splits, deterministic rounding and simplification. Description-only edits preserve frozen rates. Selected-currency display rounding never changes stored balances. Settlements are records of payments already made, not processed payments.
- `/ai/connections` lists and revokes grants/refresh sessions. Already-issued access tokens may remain usable until expiration. This does not revoke Drive access.
- The same page offers connection shortcuts: Claude’s documented [prefilled custom-connector link](https://claude.com/docs/connectors/building/directory-vs-custom#custom-connector-install-link), plus copy-and-open setup for [ChatGPT](https://developers.openai.com/plugins/deploy/connect-chatgpt) and [Gemini](https://support.google.com/gemini/answer/17209137?hl=en). ChatGPT/Gemini do not have a documented URL-prefill contract; these buttons copy the public server URL and explain the remaining step. Gemini’s custom-app account/region restrictions still apply. Clipboard denial falls back to a selected URL for manual copying; nothing is connected silently. Reopen the Claude shortcut after signing in if its form loses the prefilled values.
- Shortcuts use `supabaseUrl + /functions/v1/mcp`. If the owner deployed a canonical MCP gateway/custom domain, set the optional public `mcpUrl` in `public/config.js` to that exact endpoint. No new credentials are needed. Only the endpoint and display name go into install links; trip/account details and tokens are excluded.
- OAuth identity scopes (`openid`, `email`, `profile`) **do not restrict database access**. A connected AI gets delegated account access under membership/RLS, within the connected person’s admin/user trip roles. Consent explicitly explains this. Tool limits do not sandbox a malicious client that uses its bearer token directly with the app's existing APIs. Only connect trusted clients; per-trip/read-only delegation would require additional OAuth-aware policies/functions and is not claimed here.
- No service-role key is used. Official middleware verifies the caller; database functions retain membership, file privacy, version, audit and settlement-party checks. File bytes and Drive credentials are never returned by MCP tools. The connector logs no tokens, payloads or provider errors. Auth/review pages are no-store/no-referrer.
- Each signed-in user gets 30 tool calls/minute. SDK discovery/initialization and Auth calls still consume hosting resources: this is abuse control, not a provider-wide billing cap. Monitor shared quotas and remain on free plans if billing is unwanted. Supabase Free may pause after inactivity.
- Reviews expire after 15 minutes. Receipt/status rows remain for recovery and retry safety. Plan owner-managed retention from real usage before a large public launch; silently purging receipts can re-enable duplicate retries.

## Focused local checks

Development dependencies stay in a temporary folder, outside the static app. Point `PGLITE_MODULE` at an installed `@electric-sql/pglite` module for the ephemeral database:

```sh
npm install --prefix /tmp/elsewhere-mcp-check --ignore-scripts @modelcontextprotocol/server@2.4.0 zod@4.3.6 @electric-sql/pglite
MCP_TEST_MODULES=/tmp/elsewhere-mcp-check/node_modules \
PGLITE_MODULE=/tmp/elsewhere-mcp-check/node_modules/@electric-sql/pglite/dist/index.js \
node --experimental-default-type=module --test tests/mcp.test.mjs
```

Sources: [Supabase MCP hosting](https://supabase.com/docs/guides/ai-tools/byo-mcp), [OAuth setup](https://supabase.com/docs/guides/auth/oauth-server/getting-started), [OAuth token/RLS scope](https://supabase.com/docs/guides/auth/oauth-server/token-security), [OpenAI MCP requirements](https://developers.openai.com/plugins/concepts/mcp-server).


## Inline document upload (1.3)

Ask “Attach this ticket to my train” or “Add the hotel booking to my stay.” `upload_document` opens the standard MCP Apps resource `ui://elsewhere/document-upload-v1.html`. The user chooses a PDF/DOCX/JPEG/PNG, edits its name/category/date, selects a stay/place/journey and submits. The 10 MB cap applies before optimization; shared by default, with Keep private available. The same loss-preserving optimizers used by website uploads retain text/QR detail and signed documents. A host-provided ChatGPT file reference can expose a Use chat attachment button; otherwise choose the original file. No raw bytes, base64, Google credentials or upload tokens are added to model-visible results.

The self-contained HTML uses the official MCP Apps SDK 2.0.4. It has no remote scripts, runtime build or Node application. The static file and browser fallback is `/ai/upload`; unsupported hosts get a preselected link. Inline rendering and chat-file access depend on the AI host/account. Google may require tool/resource re-ingestion; a published app needs a new console version. Do not claim all live providers were tested.

`list_documents` now shows attachments. `link_documents` preserves existing links and supports `stay` (hotel place ID or stay entry ID), `place` and `transport`. Private metadata stays hidden by default, including private link IDs in `get_trip`.

The UI-only begin tool verifies membership and reserves one document with a retry-safe operation ID. A 10-minute random capability is returned only in tool `_meta`; only its hash is stored. The separate `mcp-upload` function accepts that capability in Authorization and can upload only the bound document. It cannot search/download/delete Drive files or change upload ownership/sharing. The existing Drive handler retains encryption, file caps, quota checks, private storage and file verification. Completed retries return the same document; final additive linking preserves concurrent links. If the target disappears/is full, the file stays in Documents for relinking. Removing a file invalidates its old upload intent.

Owner deployment:

1. Apply **021_mcp_document_uploads.sql** after 020. If old migrations were applied manually and have no CLI history, apply only this file (`supabase db query --linked --file supabase/migrations/021_mcp_document_uploads.sql`) rather than replaying older migrations.
2. Deploy `mcp-upload` and the updated `mcp` function with `--no-verify-jwt --use-api`. The upload function reuses existing Drive secrets; the MCP function still receives no Google/service-role credentials. Each handler validates its own scoped authorization. No extra AI API key, Google scope or paid storage is required.
3. Deploy Firebase Hosting for the browser fallback, consent copy and shared optimizer. The MCP inline resource is bundled into the function; Firebase does not iframe the authenticated website into AI hosts.
4. Refresh/reconnect custom AI connections and start a fresh chat. Registered apps must sync/review their updated tools and UI resources in their provider console.

To rebuild the inline artifact deliberately, install `@modelcontextprotocol/ext-apps@2.0.4` and `esbuild@0.28.2` in a temporary directory, set `MCP_APP_MODULES` to its node_modules, and run `node mcp/package-upload-app.mjs`. The generated module is checked in for deployment; no customer setup is needed.

### Map pins from AI itineraries

`import_itinerary.stops[]` and `save_place` accept numeric `lat` and `lng`. Supply both from an exact-place map/search result or a user-provided pin. The MCP service validates ranges and retains pins through the existing atomic import, so the website shows the same numbered pins and daily routes as manually added places. No address or map URL is stored. Omitted coordinates preserve an existing pin on edit; two explicit null values clear it. Partial, non-finite or out-of-range pairs are rejected.

New MCP trips enable maps by default; an explicit `maps_enabled: false` remains respected. An import reports `map.enabled`, `map.located_stops` and `map.unlocated_stops`. The AI must resolve the exact name and locality before supplying coordinates, never guess from memory or substitute a city centre. If it cannot verify a location, saving still works by name and the AI reports that missing pin. Correct existing pins with `update_place_location`, an existing `place_id`, fresh `expected_version` and required numeric `lat`/`lng`; it preserves names, notes, tags, visits and linked files. The tool rejects missing/null or invalid coordinates and conflicting versions. AI hosts must verify the exact venue and locality with their search/map tools or a user-provided pin before calling it; never duplicate an itinerary to add coordinates. This change does not introduce server-side geocoding or bypass map search quotas.

After deploying the MCP function, refresh the custom connection's schemas (Gemini Tool schemas → Sync schema, or reconnect) and start a new chat to expose the coordinate inputs. No database migration or website map rewrite is needed.

### Single-destination cover searches

AI cover searches use one prominent place name in `cover_keyword`, chosen from the main base, traveller emphasis or most nights/activities. For example, a Dalhousie/Khajjiar trip searches **Dalhousie**, not the complete route plus region. Older callers that send a destination list are reduced to one place: prefer the sole destination named in the trip title, otherwise the first listed destination. Multiword names stay intact. One photo query is made; attribution and the existing failure fallback remain unchanged.


Checklist support requires migrations 027 and 028 and the updated MCP deployment. Shared tasks are returned by get_trip/get_checklist; reminder subscriptions and keys are private and excluded. Use task IDs/versions to edit, and include all IDs/versions when reordering. AI import includes a practical outstanding checklist by default; never invent deadlines or booking completion. Device reminder permissions remain a personal website opt-in. See [CHECKLIST_REMINDERS.md](CHECKLIST_REMINDERS.md) for owner setup and delivery limits.

## Version 1.5: themes and trip management

See [the complete feature/tool map](MCP_CAPABILITIES.md). Apply migration **032_mcp_trip_management.sql** after 031, deploy the MCP function and updated website, then refresh/reconnect custom AI schemas and start a new chat. All nine explicit themes are listed in planning/formatting prompts. Final paste exports include root `theme`; import review can change it before an atomic plan/theme save. Existing exports without a theme still work. New tools cover read-only sharing, guest requests, uploaded document metadata, detaching attachments, invitation re-enabling and checklist removal reviews. Existing membership, private-file and final destructive-review restrictions remain in effect.

## Version 1.6: trip admin and user roles

Apply **033_trip_roles.sql** after 032. See [Trip roles](TRIP_ROLES.md) for the permission table and existing-trip ownership rule. `get_trip_permissions` and `get_trip` describe the connected person's current role. Users can add/edit; admins additionally control deletions, resets, reversals, sharing, invitations and join approvals. `set_member_role` changes an existing active participant's role; `remove_trip_member` prepares a browser confirmation. No direct adding of participants is offered. The database enforces the same rules for browser, legacy, offline-sync and MCP calls. Refresh/reconnect AI schemas after deployment.
