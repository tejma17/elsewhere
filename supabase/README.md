# Backend

Supabase hosts authentication, Postgres/RLS, RPCs and Edge Functions. Browser
assets are hosted separately. [config.toml](config.toml) defines the local
project name and function gateway JWT settings; it does not contain credentials
or prove a remote project's deployed configuration.

- [Functions](functions/README.md): request entry points, authorization and integrations.
- [Migrations](migrations/README.md): schema history, version conflicts and SQL changes.
- [Configuration](../docs/CONFIGURATION.md): public versus server settings.

## Trip data model

This is a conceptual map of the current entities, not a replacement for SQL
constraints or the full schema.

```mermaid
erDiagram
  TRIPS ||--o{ PARTICIPANTS : membership
  TRIPS ||--o{ DAYS : schedule
  TRIPS ||--o{ PLACES : saved_places
  PLACES ||--o{ ENTRIES : scheduled_visits
  TRIPS ||--o{ TRANSPORTS : journeys
  TRIPS ||--o{ DOCUMENTS : metadata
  TRIPS ||--o{ CHECKLIST_ITEMS : tasks
  TRIPS ||--o{ EXPENSES : native_ledger
  EXPENSES ||--o{ EXPENSE_SPLITS : shares
  TRIPS ||--o{ SETTLEMENTS : payments
```

| Entity | Meaning and important distinction |
| --- | --- |
| `trips` | Dates, currency, timezone, appearance and trip metadata |
| `participants` | Active authenticated membership and roles; different from a public guest request |
| `days` | Per-day context/notes; scheduled visits live in entries |
| `places` | Saved locations, including ideas not scheduled on a day |
| `entries` | A place's scheduled visit, including day/time/order; do not confuse entry ID with place ID |
| `transports` | Journey records with optional links/attachments; separate from a place's type label |
| `documents` | Metadata, ownership, sharing and storage state; file bytes normally live in the uploader's Drive |
| `checklist_items` | Trip tasks with shared or owner-private visibility |
| `expenses`, `expense_splits`, `settlements` | Native ledger in minor units; linked SharePenny is a separate service contract |

Read [001_elsewhere.sql](migrations/001_elsewhere.sql) for the initial model,
then the later definitions in the relevant feature migrations. Private schemas
hold invitations, capabilities, integration state, worker delivery state and
other data that browser roles must not query directly.

## Access and concurrency

The browser uses Supabase Auth plus `ew_*` RPCs. SQL checks membership and
admin requirements, and RLS restricts direct row access. `ew_snapshot` is a
member-facing projection; public itinerary functions have a narrower allowlist.
Private documents and checklist items retain owner checks.

Many mutation RPCs require an expected version. The current conflict migration
returns HTTP 409 for stale edits; preserve rollback and refresh/retry behavior.
A successful UI validation does not bypass server validation.

MCP operations use the delegated caller's authority. Service-role paths belong
only in narrowly checked server handlers. A function with gateway JWT checking
disabled is not necessarily unauthenticated: inspect its own handler's checks.

## Local verification

```sh
npm run test:database
```

This uses PGlite and synthetic identities, not a linked Supabase project. It
does not run the full Supabase Auth server, Realtime or cron workers. Read the
[test limitations](../docs/TESTING.md) before treating a local pass as evidence
of production behavior. Applying migrations or deploying a function is a
separate [release operation](../docs/DEPLOYMENT.md).
