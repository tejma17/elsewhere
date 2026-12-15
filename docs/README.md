# Developer documentation

Start here when joining Elsewhere. Run all commands from the repository root
unless a guide says otherwise. This documentation describes the checked-in
implementation; a local build does not prove what is deployed.

## First hour

1. Follow [Development](DEVELOPMENT.md) to install, build and open the app.
2. Read [Architecture](ARCHITECTURE.md) for the runtime and build boundaries.
3. Use [the code map](#code-map) to find the owner of the feature you are changing.
4. Read [Contributing](../CONTRIBUTING.md) and run the relevant
   [tests](TESTING.md) before submitting a change.

## Working guides

| Guide | Answers |
| --- | --- |
| [Development](DEVELOPMENT.md) | How do I run and rebuild this project? |
| [Configuration](CONFIGURATION.md) | Which settings are public, local or server-only? |
| [Architecture](ARCHITECTURE.md) | How do the browser, UI adapters and services connect? |
| [Testing](TESTING.md) | Which checks cover my change, and what do they not cover? |
| [Troubleshooting](TROUBLESHOOTING.md) | Why am I seeing an old screen, a missing module or a rejected request? |
| [Deployment](DEPLOYMENT.md) | How are candidates reviewed, published and rolled back? |
| [Security](../SECURITY.md) | How are credentials and vulnerability reports handled? |

## Code map

Each source area has its own README with entry points and change guidance.

| Area | Responsibility |
| --- | --- |
| [public/](../public/README.md) | Browser controller, stores, domain rules, base views and static entry pages |
| [beta/](../beta/README.md) | The approved **live** UI, responsive layouts, trip themes, weather and PDF presentation |
| [supabase/](../supabase/README.md) | Backend boundaries and trip data model |
| [supabase/functions/](../supabase/functions/README.md) | Edge service catalogue and request authorization |
| [supabase/migrations/](../supabase/migrations/README.md) | Schema history, RPC ownership and migration conventions |
| [mcp/](../mcp/README.md) | AI tools, document panels and provider distribution |
| [scripts/](../scripts/README.md) | Setup, build pipeline, previews and release tooling |
| [tests/](../tests/README.md) | Test layout, fixtures and feature-to-suite map |

`beta/`, `Pocket` and `Journey` are historical implementation names. They do
not describe separate projects. Start from the public build when checking the
live design; do not run the removed `design-previews/` prototypes.

## Features

- Planning: [quick planning/import](features/QUICK_PLANNING.md),
  [planning prompt](features/TRAVEL_PLANNING_PROMPT.md),
  [video description/transcript import](features/VIDEO_IMPORT.md).
- Collaboration: [trip roles](features/TRIP_ROLES.md),
  [expense membership](features/EXPENSE_MEMBERSHIP.md),
  [read-only sharing and PDF](features/SHARED_ITINERARIES.md).
- Presentation: [destination themes](features/DESTINATION_THEMES.md),
  [Home artwork](features/HOME_IMAGE.md).
- Documents: [background text extraction](features/DOCUMENT_TEXT.md).
- Weather: [module map and calculation boundaries](../beta/README.md#weather).

## Integrations

- [Google Drive](integrations/GOOGLE_DRIVE.md)
- [MCP connector](integrations/MCP.md), [capabilities](integrations/MCP_CAPABILITIES.md)
  and [provider publishing](integrations/MCP_PUBLISHING.md)
- [MCP gateway](../mcp/gateway/README.md)
- [SharePenny service boundaries](../supabase/functions/README.md#sharepenny-services)

## Operations and evidence

- [Manual acceptance](operations/ACCEPTANCE.md)
- [Activity notifications and email](operations/ACTIVITY_NOTIFICATIONS.md)
- [Checklist reminder worker](operations/CHECKLIST_REMINDERS.md)
- [Usage dashboard](operations/USAGE_DASHBOARD.md)
- [Maps restoration history](operations/FREE_MAPS_RESTORE.md)
- [Git preparation report](reports/GIT_READINESS.md) and
  [security review](reports/SECURITY_REVIEW.md): dated evidence, not current CI results.

Feature guides contain some version-by-version history. Their migration names
are prerequisites for that feature, not a complete fresh-database recipe.
Use the [migration guide](../supabase/migrations/README.md) for schema work and
the [release guide](DEPLOYMENT.md) for any publication. The
[currency reference](currency-source.json) is test/reference data, not a live rate feed.
