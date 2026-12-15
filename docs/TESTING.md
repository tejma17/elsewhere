# Testing

Install with `npm ci` on Node 22 or newer. Run commands from the repository root.
The default automated suites use synthetic data, mocks and local PostgreSQL/WASM;
they do not require production credentials.

## Commands

| Command | Coverage | Limits |
| --- | --- | --- |
| `npm run check` | JS syntax/imports, excluded paths, credential patterns | Not a complete type checker or security audit |
| `npm run docs:check` | Authored Markdown links/anchors and npm script names | Does not fetch external websites |
| `npm test` | Unit and mocked-service top-level `.test.mjs` files | Includes adapter/source contracts; not a real-browser layout pass |
| `npm run test:database` | PGlite SQL/RLS/RPC suites | Platform services are stubbed; no remote project changes |
| `npm run verify` | Build + workspace/docs checks + unit tests | Database and optional browser suites remain separate |
| `npm run audit:dependencies` | npm's dependency advisory report | Network-backed, point-in-time dependency information |

The [test runner](../scripts/run-tests.mjs) assigns files to the database group
when their source references `PGLITE_MODULE`, the activity DB fixture or PGlite.
It uses concurrency 4 for unit files and 1 for database files. If a new database
suite uses a different fixture, update the classifier so it cannot accidentally
run in the wrong group.

## Focused runs

For pure/helper or mocked suites:

```sh
node --test tests/domain.test.mjs tests/itinerary-time-edit.test.mjs
node --test tests/beta-pocket-ticket.test.mjs tests/pocket-live.test.mjs
```

For a database suite outside the group runner, supply its module location:

```sh
PGLITE_MODULE="$PWD/node_modules/@electric-sql/pglite/dist/index.js" \
MCP_TEST_MODULES="$PWD/node_modules" \
node --test tests/mcp.test.mjs
```

Do not substitute a live connection string. The [test map](../tests/README.md)
identifies suites for each feature. Build first for suites that inspect packaged
artifacts. A skipped historical-artifact check is not a pass for that artifact;
read its skip reason before claiming coverage.

## Database fidelity

The fixtures create synthetic Auth identities and execute application SQL.
PGlite cannot run Supabase-managed `pg_cron`/`pg_net`, so the fixture strips
those extension declarations and stubs platform tables/functions. Some suites
load an explicit migration list; the activity fixture loads a broader set.
Dedicated SharePenny metrics migrations are excluded from relevant trip fixtures.

Consequently these tests can demonstrate SQL permissions, projections, rollback
and conflict behavior under the fixture. They cannot prove remote migration
history, Auth configuration, worker scheduling, Realtime behavior, outbound
delivery or a provider's availability. Inspect
[supabase-platform.mjs](../tests/fixtures/supabase-platform.mjs) and
[activity-db.mjs](../tests/fixtures/activity-db.mjs) when extending coverage.

## Browser and manual verification

`tests/*.cjs` are optional browser scripts. Read the chosen script before
running: some mock backend calls, some expect a configured preview, and their
ports/scenario options differ. They require Playwright, optionally supplied by
`PLAYWRIGHT_MODULE`, and may accept `CHROME_BIN`, `TEST_URL` or output settings.
They are not run by the default npm test commands.

For UI changes, check the rendered public build in the Codex built-in browser
at compact phone and wide desktop sizes. Include long titles, empty/populated
states, scrolling, dialog/back behavior, keyboard focus and safe areas as relevant.
Use synthetic or explicitly approved test trips for changes involving real data.
Do not treat static markup tests as evidence that the final page looks right.
See [manual acceptance](operations/ACCEPTANCE.md).

## Test conventions

- Use deterministic dates, identities and data. Freeze time for forecast and
  current-trip tests; do not tie fixtures to today's wall clock.
- Test the behavior and access boundary, including failures/rollback when relevant.
- Keep account permissions, expense arithmetic and public/private projections
  intact. Do not rewrite domain logic to satisfy an obsolete fixture.
- Store generated screenshots/reports in ignored output directories. Never
  check real trip exports, tokens or provider responses with private data into Git.
