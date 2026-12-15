# Trip admins and users

Roles belong to a trip, not the whole account. Creating a trip makes its creator Admin. People joining through a code or an approved request become Users. Existing trips assign Admin to their earliest active participant because the original schema did not store a separate creator. No one is added directly by an admin.

| Action | User | Admin |
| --- | --- | --- |
| View the full trip after joining | Yes | Yes |
| Add and edit plans, places, transport, notes and checklist tasks | Yes | Yes |
| Add and correct expenses; record an actual settlement | Yes | Yes |
| Upload files and attach additional tickets/bookings | Yes | Yes |
| Edit trip details, currency, map and appearance | Yes | Yes |
| Delete or restore trip records; reset or replace an existing itinerary | No | Yes |
| Reverse a recorded settlement; archive or delete the trip | No | Yes |
| Remove attachments or shared documents from the trip | No | Yes |
| Rotate, reset, enable or disable invitation/read-only links | No | Yes |
| Approve or decline contributor and guest requests | No | Yes |
| Remove participants or change an existing participant's role | No | Yes |
| Leave yourself once your own expense balance is clear | Yes | Yes, with another active admin |

Private uploads remain visible only to their uploader. Personal account actions, private upload deletion and unfinished-upload cleanup stay with the owner. An admin can remove a shared document from the trip while preserving its uploader's Drive file and My uploads record; they cannot erase another person's Drive file or read their private files.

Removing a participant deactivates membership rather than deleting the participant row. Expense splits, payments and audit history remain intact. Their own files remain accessible in My uploads. They can rejoin as a User with a code generated after removal, or request admin approval through the read-only link. Re-enabling the old code does not undo removal. The last admin must promote another existing participant before leaving or being demoted.

Leaving requires only the traveller's own net balance to be zero; other people may still owe. Linked SharePenny groups check every recorded currency using their source ledger. Leaving or removal in either app never removes membership in the other app. Former trip participants remain in expense history but leave the travelling-party list. Matching issues are shown only in Expenses. See [expense membership and recovery](EXPENSE_MEMBERSHIP.md) for deleted-group recovery, distinct admins and release steps.

## Enforcement

Migration **033_trip_roles.sql** adds roles and participant versions, backfills existing trips and protects all public RPCs. Table guards also block deletion flags submitted through old saves and the offline finance endpoint. Membership, destructive actions and role changes are checked inside transactions with trip locks. Direct table writes remain denied. Personal Drive deletion is authorised before the file service starts deleting bytes. Removal cancels pending upload leases and reminder subscriptions. Online clients discard cached trip data after access is revoked; already downloaded material cannot be remotely recalled from an offline device.

The website hides admin-only controls. MCP exposes `get_trip_permissions`, participant roles/versions, `set_member_role` and `remove_trip_member`. The latter prepares an expiring website confirmation. Existing deletion/reset/reversal reviews recheck admin permission when confirmed, including reviews prepared before a demotion. MCP never grants higher permissions than the connected person. Provider tool approvals remain separate.

Apply migration 033 after 032, deploy the updated MCP function, then deploy the website. Regenerate provider packages using `node --experimental-default-type=module mcp/package.mjs`. Refresh or reconnect custom AI schemas and start a new conversation after the update.
