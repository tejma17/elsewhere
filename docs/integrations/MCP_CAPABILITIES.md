# Trip controls available to AI

Use `get_trip_capabilities` to discover this map from any connected AI. Read the current trip/record versions before edits. Requested routine changes do not add an extra chat confirmation; the AI provider still controls tool permissions.

| Website feature | MCP tools |
| --- | --- |
| Trips, dates, currency, map setting, cover, archive/restore | `list_trips`, `get_trip`, `create_trip`, `update_trip` |
| Manual trip appearance | `list_trip_themes`, `set_trip_theme`; optional `theme` in create/update/import |
| Planning conversation and shared research | `plan_trip`, `get_planning_guide`, `save_trip_context` |
| New itinerary, days, Ideas, stays, transport, order and visited status | `import_itinerary`, `save_place`, `save_stop`, `move_stop`, `save_day`, `save_transport`, `mark_visited` |
| Exact map pins | `update_place_location`; verified coordinates on places/imports |
| Final map coverage | `check_trip_map`; real missing-place IDs/versions, pinned/total counts and map-off status |
| Checklist, dates, completion and order | `get_checklist`, `save_checklist`, `reorder_checklist` |
| Expenses, corrections, settlements, balances, simplification and chart data | `get_expenses`, `save_expense`, `record_settlement`, `get_balances`, `get_spending_summary`, `get_expense_history` |
| File upload and booking attachments | `upload_document` (inline panel or website); `list_documents`, `link_documents`, `unlink_documents` |
| Shared PDF/DOCX/image text | `read_trip_document` (first-use browser preparation, then paginated cached text; private files excluded) |
| Uploaded filename, category, date and privacy | `update_document` (uploader only) |
| Read-only itinerary links | `get_itinerary_share`, `set_itinerary_sharing` |
| Contributor invitations | `get_invitation`, `enable_invitation`; rotate/disable via review |
| Participants and join requests | `get_trip_people`, `join_trip`, `review_join_request`, `review_guest_request` |
| Deleted SharePenny group recovery | `recover_sharepenny_group` (verified deleted/missing group; trip-admin website confirmation) |
| Deletion, restore, reset, leave, settlement reversal and checklist removal | `prepare_removal`, then the existing website review |
| Uncertain write/timeout | `get_request_status`, then retry the original operation and arguments |

Read-only sharing is the default share type. It exposes the itinerary and map only. Guest approval never grants document, expense or editing access. Contributor invitation codes remain a separate explicit choice.

## Final map check (1.10.1)

After saving an itinerary, the AI must call `check_trip_map`, resolve exact missing venues with its own map/search tools, and update existing places through `update_place_location`. Recheck and report pinned/total places plus any unresolved names and reasons. This also works for older trips; no recreation or reimport is needed. The check counts each saved place once, including stays and Ideas, and excludes deleted places. It checks numeric coverage, not the accuracy of the venue identification.

Place, visit, pin and import saves return fresh map coverage, including on receipt retries. `workflow_status: saved_with_missing_pins` means the record saved but map follow-up remains. `saved_map_check_required` means the save succeeded but the coverage read failed; retry the read, not the write. `get_trip` includes the same coverage. Missing-place results contain real IDs and versions, rather than only import-local stop IDs. Name-only places stay valid when coordinates cannot be verified, and explicit map-off settings are respected.

For this update, deploy the `mcp` Edge Function with the shared `mcp/place-coordinates.mjs` module. No database migration, new key or paid service is required. Refresh/reconnect custom MCP schemas and start a new conversation so `check_trip_map` and the updated instructions are available. Before distributing plugin ZIPs, rebuild them with `node --experimental-default-type=module mcp/package.mjs`; existing archives are not changed by editing source instructions.

## Personal steps

Google sign-in, Drive consent/revocation, profile changes, connection management and notification permission remain account-owner steps. The upload panel chooses and uploads files without exposing file bytes or Drive credentials to the AI. PDF/CSV downloads, document viewing and offline preparation use the website. Final deletion/reset/reversal/leave reviews stay in the website. No payment is processed. Live travel/map research comes from the AI host, with unverified places kept unpinned.

## Theme contract

Available IDs: `classic`, `tropical`, `alpine`, `urban`, `woodland`, `desert`, `countryside`, `heritage`, `winter`. Themes are explicit settings; destinations never trigger automatic matching. Every new final `elsewhere-plan-v2` export includes a root `theme`. Older exports without it remain supported. The review displays an editable choice; plan, dates and theme save atomically. Existing trips retain their appearance during unrelated edits.

## Owner release

Apply **032_mcp_trip_management.sql** after installed migrations through 031. It adds sharing revisions and narrowly scoped functions, reusing existing membership, private-file, expense and confirmation policies. Do not replay installed migrations. Deploy the updated MCP function and Hosting files, regenerate provider packages with `node --experimental-default-type=module mcp/package.mjs`, then refresh/reconnect custom AI tool schemas and start a new chat. A registered marketplace app needs its own updated version/review.

## Admin and user roles (1.6)

`get_trip_permissions` returns the caller's current role. `get_trip_people` includes participant roles and versions. Admins use `set_member_role` to promote/demote existing participants and `remove_trip_member` to prepare an expiring removal review. No direct adding is supported. Destructive trip operations, reversals, sharing/invitation changes and join approvals are admin-only. Users retain add/edit access. See [the permission table](../features/TRIP_ROLES.md). Document removal uses `prepare_removal` with `kind: documents`: it detaches the file without deleting its Drive copy. Private uploads remain uploader-only.

## Expense membership and recovery

Trip membership and SharePenny membership are independent. A traveller can leave once their own balance is clear; the website checks linked source balances before confirming an MCP leave review. Removed travellers can rejoin with a newly generated code or admin approval. `recover_sharepenny_group` prepares a review for a verified deleted or missing source group without restoring it. Matching an already-linked group requires its SharePenny admin to participate in the trip, without requiring the Elsewhere admin role. No financial data is migrated or settled by recovery. See [deployment and behavioural details](../features/EXPENSE_MEMBERSHIP.md).
