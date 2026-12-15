# Contributing to Elsewhere

Start with the [developer documentation](docs/README.md) and
[local setup](docs/DEVELOPMENT.md). The repository is named `elsewhere`; there
is no sibling checkout required to build it.

## Before changing code

Check `git status --short` and preserve other contributors' work. Find the
owning module in the [code map](docs/README.md#code-map). Follow the style of
that module; avoid formatting or reorganizing unrelated files.

The application is vanilla JavaScript with native ES modules. Node runs build
and test tools; Supabase Edge Functions run on Deno. There is no React app,
Node web server or separate mobile application to start.

## Common changes

| Change | Start here | Verify |
| --- | --- | --- |
| A layout, theme or trip dialog | [beta/](beta/README.md) and its scoped CSS | Rebuild; check mobile and desktop, keyboard and reduced motion |
| Trip or itinerary behavior | [public/](public/README.md), `app.js`, `store.js`, domain helper | Focused unit tests; database tests if the RPC contract changes |
| A new saved field or permission | [Supabase](supabase/README.md) and a new migration | SQL/RLS tests, store projection, MCP/public sharing projections |
| An AI tool or document panel | [mcp/](mcp/README.md) and `functions/mcp/` | MCP contract/progress tests; rebuild generated panels |
| A document upload or preview | Browser upload modules and Drive/document services | Type/size/privacy checks, preview and offline behavior |
| A guide or script | [scripts/](scripts/README.md) and [docs/](docs/README.md) | `npm run docs:check` and `npm run check` |

## Implementation conventions

- Put reusable calculations in small domain modules; keep DOM rendering and
  network access outside those helpers where practical.
- Follow the existing `data-action`/`data-*` contract between views and the
  delegated handlers. A markup rename can break an adapter or a dialog.
- Read [the UI build notes](beta/README.md#build-adapters) before changing a
  controller block matched by a `build-*.mjs` transform.
- Add a new migration for database changes. Do not rewrite deployed history.
  Keep authorization in SQL/RLS or the relevant service, even if the UI hides
  an action.
- Preserve integer minor-unit expense calculations and trip timezone/date
  semantics. Native and linked SharePenny balances have distinct contracts.
- Use the theme's existing tokens and scope selectors to the intended screen.
  Keep touch targets usable while checking compact layouts at 320 px and wide
  desktop sizes. Respect safe areas, focus visibility and reduced motion.
- Keep provider credentials, real trip exports and release evidence out of
  source and fixtures. See [Security](SECURITY.md).

## Before requesting review

1. Rebuild after source changes: `npm run build`.
2. Run `npm run check`, `npm run docs:check` and relevant
   [test suites](docs/TESTING.md). Use `npm run verify` for the standard local gate.
3. Run `npm run test:database` for SQL, permission or persistence changes.
4. Inspect the actual rendered feature at mobile and desktop sizes for UI changes.
5. Update the owning guide when behavior, configuration or commands change.
6. Review `git diff --check`, the diff and `git status --short`. Stage named
   source files; generated outputs and private configuration stay ignored.

Describe the problem, resulting behavior and checks performed in the change
description. Note checks you could not run. Keep deployment separate from
development; [building never publishes](docs/DEPLOYMENT.md).
