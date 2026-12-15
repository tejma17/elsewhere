# Activity notifications and major-update email

The bell and **Profile → Notifications** open a private, categorised inbox. Account changes belong only to that account. Trip activity belongs only to recipients who are still approved participants. Named read-only guests never receive documents or financial notifications.

| Activity | Inbox / optional browser alert | Optional email |
| --- | --- | --- |
| Account created / first successful sign-in | Account owner only | **Required welcome email with first sign-in details** |
| Each subsequent fresh sign-in | Account owner only | **Required security email with sign-in details** |
| Traveller joins, leaves or is removed; named guest approved | Yes | Yes |
| Shared document finishes uploading | Yes | No |
| Stops, stays, transport, ordering, visit status, day notes | Yes | No routine itinerary emails |
| Routine trip details, archive/restore or invitations | Yes | No |
| Trip deleted or content reset | Yes | Yes |
| Trip role changed | Affected traveller only | Affected traveller only |
| Built-in expense added, edited or restored | Yes | No |
| Built-in expense removed | Yes | Yes |
| Built-in settlement recorded, updated, reversed or restored | Yes | Yes |
| Profile changed; AI, Google Drive or SharePenny connected/disconnected | Account owner only | Yes |
| Token refresh, internal sync, currency-conversion bookkeeping | No extra alert | No |
| Linked SharePenny expenses or settlements | **SharePenny handles these** | **SharePenny handles these** |

These are event-based updates. Database queue inserts immediately wake the managed function through `pg_net`, which sends the request after the transaction commits. A minute-by-minute recovery worker processes missed wakes, retryable refusals, expired leases, remaining batch work and retention cleanup. It does not create daily digests or recurring emails. Existing checklist reminders remain separate.

Manual trip edits exclude their author. Trusted delegated MCP writes can notify their author too, matching SharePenny’s source policy. Account changes notify their owner. One atomic itinerary import/reorder is grouped per transaction, actor and trip. Expense/settlement messages are derived from the existing immutable audit path; financial records and calculations are unchanged. Idempotent operation retries do not create a second audit or notice.

## Source ownership and privacy

Expense notifications are generated only when `expense_provider='elsewhere'`. Linking SharePenny removes old native expense notifications and their queued deliveries. Inbox reads, browser delivery claims and email dispatch all check the current provider again. SharePenny’s own API/notification implementation remains responsible for its ledger; Elsewhere does not mirror or email those financial changes.

Pending, private or removed documents produce no shared upload notice. Making an uploaded file private removes its existing notice and pending deliveries. Messages contain no document names/contents/links, attachments, itinerary notes, expense notes, invitation codes or tokens. Expense messages may identify the expense title. Emails include only a short event summary and a link to the authenticated trip/account page. No public itinerary share link is created for email.

The 30-day inbox has pagination, read states, realtime updates and a visible-page 60-second/focus/reconnect fallback. Former members cannot read or receive future trip notifications. Already delivered browser alerts/emails cannot be recalled. Account switching clears cached UI and guards late responses. Browser push details are bound to the signed-in account; signing out removes the device subscription.

## Email preferences and delivery

Site email delivery is **off by default** until the owner enables it. Once enabled, account-creation and sign-in emails are required service messages and cannot be disabled through user preferences. Other emails remain opt-in, independently of browser notifications. In **Notifications → Email alerts**, a signed-in person can choose optional Account, Trip, Documents, Expenses and Trip settings updates. Document email is disabled. Settlement events and removed expenses are the only built-in financial emails. Trip emails cover deletion, content resets and the recipient’s own role change. Only future eligible events queue mail; enabling delivery does not backfill historical notifications. Reading a major update in the app does not change an explicit email opt-in. Disabling optional email/categories cancels only optional pending work. Verified address, current access and applicable preferences are checked again immediately before dispatch.

Required account messages come from trusted `auth.users` / `auth.sessions` database events, not client-reported sign-in callbacks. The first successful session of an account created after migration 047 receives one welcome email that also records its first sign-in. Later fresh sessions receive a sign-in security email, including a new login on a previously used device. Token refreshes, page reloads, focus changes and existing sessions at migration time do not generate emails. Existing accounts receive security mail at their next fresh sign-in, without a retrospective welcome email.

Device type and browser are inferred conservatively from Auth's recorded user agent. The email also includes the recorded IP address and explicit UTC time. Missing data is labelled unavailable; hardware model, city and country are not guessed. Raw user agents and IPs are stored only in the private security-detail table, are available only to the delivery worker, and expire with the 30-day activity inbox. Other travellers and MCP cannot read them. Signing out deletes the Auth session but does not erase the already recorded security event.

Brevo is accessed only from the managed function. The browser receives neither its API key nor recipient addresses from other accounts. One request contains one recipient. The worker uses Brevo’s documented batch idempotency key with a stable delivery UUID, HTML-escapes user text and links only to the configured HTTPS site.

A database lock limits reservations across concurrent workers. The default cap is **270 attempts in any rolling 24 hours**, with a schema maximum of 300; failed/unknown sends also consume allowance conservatively. Required account messages take priority over optional pending messages, but still obey the cap and the owner's global pause. Required means no user opt-out, not guaranteed delivery through provider failures or an exhausted free quota. Pending emails can wait for allowance, up to seven days. The cap counts this integration only, so keep other apps’ usage on a separate allowance or reduce the cap. No code upgrades a plan, purchases credits or bypasses quota refusals. Stay on Brevo’s free plan.

Definite rate/credit refusals wait and retry, at most five attempts, for up to seven days. Ambiguous network/server failures or expired send leases become `uncertain` and are **not replayed automatically**, avoiding duplicate mail after a lost acknowledgement. Provider acceptance is recorded separately from actual inbox delivery. Bounces/complaints and sender approval remain provider-managed.

## Owner setup and deployment (only when authorised)

Current changes can be reviewed locally. Do not deploy until the owner requests it.

1. Apply migration `044_activity_notifications.sql` if it is not already present, then apply **`046_major_activity_email.sql`** and **`047_account_security_email.sql`** once, in order. If 044/046 are already applied, run only 047. Do not replay historical migrations. Migration 045 is the independent membership-recovery change.
2. Use Brevo's free plan and verify the personal email configured as the sender. Brevo replaces free-mail sender addresses with a compliant provider-managed address; an authenticated owned domain can be added later. Website hosting stays on Firebase. Create a transactional **API key**, not an SMTP key. See [Brevo sender setup](https://developers.brevo.com/docs/getting-started-with-senders-and-domains), [personal sender behaviour](https://help.brevo.com/hc/en-us/articles/14925263522578-Comply-with-Gmail-Yahoo-and-Microsoft-s-requirements-for-email-senders) and [transactional API](https://developers.brevo.com/docs/send-a-transactional-email).
3. Save these in the Supabase Dashboard’s managed-function secrets, never in chat, browser config or source: `BREVO_API_KEY`, `ACTIVITY_EMAIL_FROM` (verified sender email), and optional `ACTIVITY_SITE_URL` (defaults to `https://elsewhere.web.app`). The function still uses the existing `CHECKLIST_CRON_SECRET`, `CHECKLIST_VAPID_KEYS`, `CHECKLIST_VAPID_CONTACT` and Supabase service credential. No Node application/server is needed.
4. Deploy `activity-notifications` with `--no-verify-jwt`; it authenticates the owner worker secret inside the handler. Push and email fail independently. Missing email configuration does not claim/consume email jobs.
5. With existing pg_cron/pg_net and checklist Vault secrets, run the updated `scripts/setup-activity-notifications.sql`. It replaces the single named minutely activity recovery job; preserve the checklist job. Both immediate wakes and recovery use private Vault entries `elsewhere_checklist_url` and `elsewhere_checklist_cron_secret`, matching `CHECKLIST_CRON_SECRET` in Edge Function secrets. Normal event delivery does not wait for the schedule. One transaction is coalesced into one wake, so imports and multi-recipient fan-out do not call the worker for every notification. A wake failure keeps the saved action and durable queue intact.
6. Deploy Firebase Hosting. Only after the worker secrets/sender are ready, run `scripts/enable-activity-email.example.sql` to enable site email with the 270-attempt cap. Required account emails then work without opt-in; users can opt in to optional updates separately. Setting the private configuration’s `enabled=false` pauses all further email dispatch immediately, including claimed work not yet sent. Browser/inbox notifications keep working.
7. Test a fresh Google account (welcome), a subsequent sign-out/sign-in (security alert), page reload/token refresh (no new email), and an opted-in trip recipient. No real email is sent by local tests. Check actual delivery and sender replacement in Brevo's transactional logs.

## Email template previews

Run `node scripts/preview-activity-email.mjs` to regenerate `output/activity-email/index.html`. The preview uses the production HTML renderer, with illustrative sign-in details and no live data or email sending. It shows welcome and sign-in templates together, has Dark / Light appearance controls, and links to an optional trip-update example. Preview logo URLs are resolved to local data so the preview works before deployment. Output is ignored by Git.

Branding uses the site's existing `waypoint.svg` and Sora wordmark, exported as sharp email-compatible PNGs in `public/assets/email-brand-{light,dark}.png`. `scripts/export-email-brand.cjs` can regenerate these using a local Playwright installation; this is a development tool, not a production build requirement. Match email colours to the global palettes in `public/refinement.css`. Production email uses the light palette as its compatible fallback and switches to the site's dark palette in clients supporting `prefers-color-scheme`. Body fonts have email-safe fallbacks; the wordmark is rasterised to preserve its exact typography. Logos load only from public static assets on the configured HTTPS site; there are no tracking pixels or remote font dependencies. Publish the PNG assets along with Hosting before activating the updated mailer.

## Focused checks

For delivery failures, the private worker route `POST /activity-notifications/check-email` accepts the existing worker credential and checks Brevo's account/sender readiness without sending email or exposing keys, addresses, account data or raw provider errors. An `ip_restricted` result means Brevo's API IP blocking rejected the function; Supabase Edge Functions have changing egress IPs, so a one-IP allowlist is not reliable. Configure API IP blocking appropriately in Brevo, independently of SMTP settings. Explicit IP refusals retry within the normal five-attempt bound; ambiguous sends are never replayed automatically. The recovery job must use `ew_activity_email_eligible`, so required account emails do not depend on optional preferences.

```sh
PGLITE_MODULE=/absolute/path/to/@electric-sql/pglite/dist/index.js node --experimental-default-type=module --test tests/activity-notifications.test.mjs
node --test tests/activity-email.test.mjs
PLAYWRIGHT_MODULE=/absolute/path/to/playwright CHROME_BIN=/absolute/path/to/chrome node tests/activity-ui.test.cjs
```

The database tests use real functions/RLS and skip only the unrelated pg_cron-dependent metrics migration. They cover outsiders/former members, audit add/edit/remove/restore, settlements, self suppression/MCP echo, opt-in, no daily/routine mail, private files, membership/provider rechecks, verified recipient lookup, rolling caps/leases and source ownership. Sender tests cover safe templates, single-recipient/idempotency requests, missing setup, quotas, uncertain sends and channel independence. Desktop/mobile fixtures cover email categories, drafts during live updates and account isolation. Provider delivery and real subscribed-device behaviour require an authorised live check after setup/deployment.

## Connection details (migration 050)

Apply `050_connection_details.sql` after 047, then deploy Hosting. Account creation and new sign-in emails remain required. AI authorisation/revocation now produces an owner-only Account update and an email when Profile and connections email preferences are enabled. Gemini is displayed as Gemini even when its OAuth client calls itself Google. Existing grants are not backfilled into notifications. Unchanged grants and token refreshes are silent.

Connections show their provider-recorded authorisation date and time in the viewer's timezone. New consent/SharePenny-claim flows record only a coarse device label (Mac, Windows, Android, iPhone, iPad or Linux). This is the browser used to authorise the connection, not a claim about the AI host's servers. Older grants show Device not recorded. Metadata is owner-only; active provider grants are checked on read/write, revocations hide old details, and a new authorisation timestamp cannot inherit an earlier device. No new IP addresses, raw user agents or credentials are stored in the connection table. MCP clients cannot write this browser-only metadata.

## Focused email policy (migration 051)

Apply `051_focused_activity_email.sql`, deploy the updated `activity-notifications` mailer, rerun `scripts/setup-activity-notifications.sql` and publish Hosting. Required welcome/sign-in mail stays enabled. The reduced event allowlist is checked when queueing, claiming and immediately before dispatch; unsupported pending jobs are cancelled. Existing opt-ins are retained, with Documents removed from email categories. Detailed in-app expense/document activity remains available. Linked SharePenny financial alerts remain source-owned.

A role update is delivered only to the traveller whose role changed, including self-demotion; it is no longer broadcast to the party. Trip deletion snapshots approved active participants before the deletion RPC deactivates memberships. Only the deletion notice remains visible and sendable afterwards. All previous plans, files, financial records and old trip notifications remain inaccessible. Former members/read-only guests get no deletion notice. Its website/email button opens Trips rather than the deleted workspace. No historical deletion emails are backfilled.
