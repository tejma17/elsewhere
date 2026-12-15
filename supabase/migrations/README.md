# Database migrations

SQL files in this directory are the schema and permission history. They include
tables, RLS, RPCs, grants, notification plumbing and data repairs. New work must
preserve previously deployed history.

## Reading the schema

Start with [the backend model](../README.md#trip-data-model). Useful landmarks:

| Files/prefixes | Main area |
| --- | --- |
| `001`, `002`, `005` | Core trip model, user Drive and profiles |
| `007`–`018` | Currency, itinerary moves, transport, document details, plan import and deletion |
| `019`–`026` | MCP, trip context, capability uploads, sharing, local plans and bookings |
| `027`–`033` | Checklists/reminders, plan replacement, photos and roles |
| `034`–`043` | SharePenny connection/MCP/notifications/metrics and document reading |
| `044`–`054` | Activity/email, membership recovery, connections, usage and expense settings |
| `055_rpc_conflict_codes.sql` | Stale-edit HTTP conflict handling |
| `056`–`067` | SharePenny feedback/AI/recurring/spending, grouped activity, private checklists and expense visibility |

A function can be redefined many times. To find the current behavior, search
all migrations and inspect the latest definition and subsequent grant/policy
changes. For example:

```sh
rg -n 'function public\.ew_snapshot|function public\.ew_save_entry' supabase/migrations
```

## Ordering and existing installations

Historical prefixes **023, 024 and 036 each have two files**. Do not assume a
unique numeric prefix or rename applied files to make the numbering tidy.
Local fixtures use filename order, but a deployed project's recorded history
must be reconciled by full filename/content before applying anything new.

On an existing database, apply only missing migrations after checking its
history. Do not replay data repairs or feature setup scripts blindly. A feature
guide naming an early migration is not a complete bootstrap procedure. Before
using automatic CLI push/reset on a new environment, reconcile the historical
duplicate versions with the owner; this repository does not promise that the
legacy filenames form an unattended CLI bootstrap.

## Adding a migration

- Add a new uniquely named file after the current final migration; confirm the
  latest history before choosing its number. Do not modify an applied file.
- Keep schema, validation, ownership, grants/RLS and relevant projections in
  sync. Use explicit schema qualification and the existing safe `search_path`
  pattern for privileged functions.
- Preserve expected-version conflict behavior and transactional rollback.
- Account for private fields in `ew_snapshot`, MCP and public itinerary output.
- Add meaningful authorization and rollback tests. Update explicit fixture
  migration lists when a suite needs the new definition.

## Verification and release

`npm run test:database` runs the isolated PostgreSQL/WASM suites. Their platform
shim stubs Supabase-owned services; it does not exercise real cron, network,
Auth or Realtime. See [the fixtures](../../tests/fixtures/supabase-platform.mjs)
and [Testing](../../docs/TESTING.md) for exclusions.

Backups, remote history inspection, migration application and function rollout
belong to an explicitly reviewed [deployment](../../docs/DEPLOYMENT.md), not
`npm run build` or the test suite.
