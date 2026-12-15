# elsewhere

A collaborative travel planner with day itineraries, maps, document previews,
shared expenses, private or shared checklists, weather and connected AI tools.

The website is a static PWA hosted on Firebase Hosting. Supabase provides
authentication, Postgres/RLS and Edge Functions. Trip documents use the
uploader's Google Drive with the restricted `drive.file` scope. SharePenny is
an optional expense integration.

## Local development

Requires Node.js 22 or newer, npm, and Python 3.

```sh
npm ci
npm run build
npm run dev
```

Open <http://127.0.0.1:4173>. A fresh clone starts with empty backend settings
and supports browser-local planning. To use a configured backend, edit the
ignored `public/config.js` created by `npm run setup`.

```sh
npm test                 # Unit and mocked-service tests
npm run test:database    # Isolated PostgreSQL/WASM authorization tests
npm run check            # Local imports, Git exclusions and secret patterns
npm run verify           # Build, workspace checks and unit tests
```

Tests use synthetic data. Build and verification commands do not deploy or
change the live database. Browser integration scripts in `tests/*.cjs` are
optional and require a separately installed Playwright/browser environment.

## Project layout

| Directory | Purpose |
| --- | --- |
| `public/` | Browser source, static assets, pinned browser libraries and legal pages |
| `beta/` | Approved trip UI, themes, weather and presentation adapters used by the live build |
| `supabase/functions/` | Drive, MCP, notifications, private beta and SharePenny services |
| `supabase/migrations/` | Ordered database schema and permission migrations |
| `mcp/` | AI connector resources, planning guidance and provider packages |
| `scripts/` | Local setup, packaging, preview and guarded deployment tools |
| `tests/` | Unit, mocked-service, database and optional browser tests |
| `docs/` | Architecture, operations and feature guides |

All build/test dependencies are declared here. The project does not require
another checkout or a machine-specific `node_modules` path. SharePenny rules
needed by the deployed services live in `supabase/functions/_shared/sharepenny/`.

## Configuration and deployment

- [Development and build outputs](docs/DEVELOPMENT.md)
- [Architecture and access boundaries](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Google Drive setup](docs/GOOGLE_DRIVE.md)
- [MCP connector](docs/MCP.md) and [provider publishing](docs/MCP_PUBLISHING.md)
- [Workspace security review](docs/SECURITY_REVIEW.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

Commit source, migrations, lockfiles and configuration templates. Local keys,
linked-project state, generated bundles, old previews and private release
evidence are excluded from Git. `npm run build` recreates the deployable assets.

The repository/package name is `elsewhere`. Existing cloud project identifiers
remain unchanged. This repository is private/unlicensed by default; no new
open-source licence has been assigned.
