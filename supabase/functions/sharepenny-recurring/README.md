# SharePenny repeating templates

## Model

- Explicit background-write consent, separate from MCP/Siri grants. Available to
  verified Google accounts, checked server-side using Firebase account lookup.
  Personal schedules are scoped to that account; shared repeats require current
  group-admin membership at creation and again when each expense is due.
- One pending `sp-repeat:<schedule UUID>` pg_cron job per repeating template.
  pg_cron has no native once-only API: each calendar expression is a guarded wake
  that replaces itself. No periodic all-template scanner.
- The pending wake calls this function through pg_net and is replaced with a
  per-occurrence watchdog before dispatch. Up to six dispatch attempts; terminal
  errors pause the repeat. Successful recording replaces the watchdog with the
  next calendar occurrence. Pause/stop remove it; stop erases the delegated token.
- Daily/weekly/monthly calculations run in the chosen IANA zone. Weekly uses the
  start weekday; monthly keeps its original anchor day and clamps short months.
  PostgreSQL resolves DST gaps/overlaps consistently; an overlap produces one entry.
- A row lock, revision and per-attempt lease protect scheduling state. An occurrence
  has one durable operation/expense UUID and immutable prepared payload. Financial
  commit retries use the existing audited, optimistic Firestore expense writer.
- No Admin SDK financial writes, new Firestore fields, rules, auth providers or MCP
  deployment. Membership, active participants, admin permission, currency, ordinary
  record kind and template version are checked again when the expense is due.
- A changed/deleted template, removed admin/member or changed currency pauses the
  repeat. Trip occurrences must remain inside any dates on the trip. Reconfirm
  after editing a template. Deposits/refunds are deliberately manual.
- Generated entries use reserved version-8 UUIDs beginning `5ced`, a clock badge,
  Scheduled details and a human-readable note. This is presentation metadata, never
  an authorization signal. They use ordinary expense calculations/edit/delete/history.
- Notifications use the trusted `scheduled` source, including the creator. Ordinary
  manual notifications and recipient membership rules retain their existing behavior.

## Deployment

1. Apply migrations 060, 061, 064 and 066 individually; record only applied versions.
2. Store a new random `SHAREPENNY_RECURRING_WORKER_SECRET` in Edge secrets and the
   matching `sharepenny_recurring_worker_secret` in Vault. Never store either in git.
3. Run `node scripts/package-recurring.mjs` from expense-tracker, then deploy only
   `sharepenny-recurring`. Its generated runtime includes shared schedule validation.
4. Publish the frontend and the narrow ordinary-template Firestore access rule.
   Other experimental money tools retain their owner gate. No live schedules are
   seeded. Users explicitly enable Repeat automatically in the template editor.

## Bounds and recovery

A free Supabase project can pause, and no serverless scheduler guarantees an exact
second. While the database is running, the watchdog handles lost HTTP calls, failed
functions and temporary Firebase errors without a global sweep. If the database
itself misses a wake, opening that group's Templates re-arms it. A wake over 24h late
pauses for review instead of creating a backlog. Completed/skipped occurrence IDs
remain as duplicate guards. Cron run details and private dispatch IDs are retained for diagnosis. A skipped occurrence stays skipped after a config change.

This deployment does not enable billing. Actual cost/limits depend on the existing
Supabase and Firebase plans; each occurrence uses ordinary ledger writes plus a
small amount of scheduler/auth state. No recurring expense is enabled by deployment.


## Schedule validation and editing

New schedules require today or a future date in the selected timezone, with the
first time at least a minute ahead. Existing schedules retain an immutable original
start date and can edit their anchor on or after that date. End dates, real calendar
days, clock values, timezone and frequency are checked by both the API and a database
trigger. Trip boundaries are additionally checked against the current Firebase group.

Schedule-save operation IDs make an uncertain response safe to retry. Existing active
edits retain the encrypted background grant; stopped/failed schedules receive fresh
same-account proof. Template versions do not change for unchanged content. A template
can still save independently when repeat settings are temporarily unavailable.

The November 24 repair was checked with 41 form/API/worker tests, 48 isolated PostgreSQL
cases and 123 existing app checks. Database cron/net fixtures were inert. Deployment
metadata and the authenticated no-expense worker probe are in expense-tracker's
`docs/audits/2026-11-24-repeat-validation`; physical push delivery remains unverified.
