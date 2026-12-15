# Trip and expense-group membership

The two apps have independent memberships, roles and records. No leave, removal or recovery operation deletes SharePenny people, expenses, settlements or balances.

| Scenario | Behaviour |
| --- | --- |
| A traveller leaves Elsewhere | Their own net balance must be zero. Other travellers may still owe. SharePenny checks every recorded currency. Only their trip membership becomes inactive. |
| A traveller leaves or is removed from SharePenny | They remain in Elsewhere. Expenses asks for matching review; the app does not automatically rejoin or reactivate them. |
| A trip admin removes a traveller | Trip access stops; source membership and financial history stay. The person disappears from the travelling party but remains in expense history. |
| A removed traveller wants to return | An enabled code generated after removal lets them rejoin as a User. An old or merely re-enabled code does not. Admin approval through the read-only link also works. |
| The last trip admin wants to leave | Promote another active participant first, and clear their own balance. |
| A linked SharePenny group is deleted or genuinely missing | A trip admin can disconnect the verified broken link in Expenses after confirmation, then use Elsewhere expenses or link/create another group. Restoration is unnecessary. |
| SharePenny access expires, membership changes or the network fails | Offer reconnect, matching or retry. Never treat these errors as deletion or unlock an active group. |
| The apps have different admins | For an already-linked group, any connected SharePenny group admin who is an active trip participant can match people. Deleted-group recovery belongs to the trip admin; a readable source group can be verified through another active participant's authorised connection. |

Initial linking still requires a trip admin who also administers the selected SharePenny group. Roles are never elevated automatically. Financial deletion/reversal retains the existing trip-admin and source-admin checks. People without a SharePenny account can still be included by name; connecting later claims the reviewed person and existing balance. Ambiguous, duplicate, inactive or changed identities require explicit review in Expenses. No global trip-joining prompt forces a source membership change.

## Deleted-group recovery

Recovery changes the provider pointer, with a private transaction receipt and a visible audit event. The old group's expenses and unsettled balances stay in SharePenny: recovery does not settle, migrate or forgive them. Earlier native Elsewhere records remain in history and do not reappear as active expenses. New expenses start in an empty Elsewhere ledger until another group is linked. An active SharePenny group cannot be switched this way.

Only an authenticated, verified missing-group response or a readable source record marked deleted enables recovery. Permission denial, expired credentials, imports and network failures do not. Former trip participants' connections are never used as source sponsors. If nobody in the trip can access the source group, a current participant with source access must reconnect before its state can be verified.

## Departure checks and concurrency

Native balances are calculated and membership changes committed under the trip lock. For SharePenny, the gateway reads the full source ledger, checks its revision and the traveller's reviewed identity in every currency, then issues a service-only, single-use clearance lasting 30 seconds. It is bound to the current trip, participant and linked group versions. Both normal leaving and MCP website reviews use this check; a browser cannot grant itself clearance.

The source check is a point-in-time check across separate databases. Leaving Elsewhere does not freeze SharePenny: remaining group members can record later expenses involving the person who left. Groups too large for the gateway's complete read limit require source review rather than a partial balance calculation.

## Owner release

1. Apply only the new `supabase/migrations/045_trip_expense_membership_recovery.sql` after the project's already-installed migrations. Do not replay old migrations or use a blanket database push when migration history differs.
2. Deploy the updated `sharepenny` and `mcp` Edge Functions, including `sharepenny/lifecycle.mjs`.
3. Deploy the updated Hosting files, including `public/js/trip-departure.js` and its imports.
4. Regenerate distributable AI packages with `node --experimental-default-type=module mcp/package.mjs` during the main release. Refresh custom MCP schemas/reconnect where required so the recovery tool appears.

No new keys, paid services or SharePenny Firestore rule changes are needed. The local focused tests use synthetic accounts/source responses and a PostgreSQL-compatible test database; live account, provider and deployment checks remain part of the release.
