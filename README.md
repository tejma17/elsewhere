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

New to the codebase? Start with the [developer documentation](docs/README.md),
then [Contributing](CONTRIBUTING.md). The guides explain configuration, the
data model, module ownership and common development workflows.

```sh
npm test                 # Unit and mocked-service tests
npm run test:database    # Isolated PostgreSQL/WASM authorization tests
npm run check            # Local imports, Git exclusions and secret patterns
npm run docs:check       # Documentation links, anchors and npm command names
npm run verify           # Build, workspace checks and unit tests
```

Tests use synthetic data. Build and verification commands do not deploy or
change the live database. Browser integration scripts in `tests/*.cjs` are
optional and require a separately installed Playwright/browser environment.

## Project layout

| Directory | Purpose |
| --- | --- |
| [public/](public/README.md) | Browser source, static assets, pinned browser libraries and legal pages |
| [beta/](beta/README.md) | Approved trip UI, themes, weather and presentation adapters used by the live build |
| [supabase/functions/](supabase/functions/README.md) | Drive, MCP, notifications, private beta and SharePenny services |
| [supabase/migrations/](supabase/migrations/README.md) | Database schema and permission history |
| [mcp/](mcp/README.md) | AI connector resources, planning guidance and provider packages |
| [scripts/](scripts/README.md) | Local setup, packaging, preview and guarded deployment tools |
| [tests/](tests/README.md) | Unit, mocked-service, database and optional browser tests |
| [docs/](docs/README.md) | Architecture, configuration, feature and operations guides |

All build/test dependencies are declared here. The project does not require
another checkout or a machine-specific `node_modules` path. SharePenny rules
needed by the deployed services live in `supabase/functions/_shared/sharepenny/`.

## Configuration and deployment

- [Development and build outputs](docs/DEVELOPMENT.md)
- [Architecture and access boundaries](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Google Drive setup](docs/integrations/GOOGLE_DRIVE.md)
- [MCP connector](docs/integrations/MCP.md) and [provider publishing](docs/integrations/MCP_PUBLISHING.md)
- [Workspace security review](docs/reports/SECURITY_REVIEW.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

Commit source, migrations, lockfiles and configuration templates. Local keys,
linked-project state, generated bundles, old previews and private release
evidence are excluded from Git. `npm run build` recreates the deployable assets.

The repository/package name is `elsewhere`. Existing cloud project identifiers
remain unchanged. This repository is private/unlicensed by default; no new
open-source licence has been assigned.
