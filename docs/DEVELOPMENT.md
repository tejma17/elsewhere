# Development

## Prerequisites

- Node.js 22 or newer; `.nvmrc` selects major 22 for version-manager users.
- npm, Python 3 and Git.
- Optional: Playwright for browser scripts; Supabase/Firebase tooling and
  authorized project access for backend operation or deployment.

The basic local app and default automated tests do not require cloud credentials,
Docker or a second repository. Use the committed lockfile with `npm ci`.

## First run

```sh
node --version
npm ci
npm run build
npm run dev
```

Open <http://127.0.0.1:4173>. The preview server binds to loopback and serves
`public/` with local SPA routing and Hosting headers. To change the port:

```sh
npm run dev -- --port 4342
```

With empty backend settings the app supports local planning in this browser.
Use synthetic trips for development. To connect a development backend, follow
[Configuration](CONFIGURATION.md). A local origin pointing at the production
backend can still change production records; local hosting does not isolate data.

## Edit, build, refresh

1. Find the owner in the [code map](README.md#code-map).
2. Edit source, not generated output.
3. Run `npm run build` after edits, then refresh the preview. There is no
   file watcher or hot reload in `npm run dev`.
4. Run relevant [tests](TESTING.md), then inspect the diff.

For repeated UI work, `npm run build:web` is enough after the first full build
if integration/MCP-panel source has not changed. It also rebuilds the private
payload. Use `npm run build:beta` for the private payload alone; the simple
preview server does not emulate its authenticated Edge Function.

## Configuration and generated output

`npm run setup` copies templates only when targets are absent. It does not
overwrite local settings. Template changes must be reconciled deliberately
with an existing local configuration.

| Edit this source | Generated/local counterpart |
| --- | --- |
| [config.example.js](../public/config.example.js) | `public/config.js` (ignored local public settings) |
| [firebase.template.json](../firebase.template.json) | `firebase.json` (ignored local Hosting config and generated beta CSP) |
| [base-index.html](../beta/base-index.html), UI JS/CSS | `public/index.html`, `public/connections.html`, `public/pocket-assets/` |
| [base-sw.js](../beta/base-sw.js) | `public/sw.js` with release-specific cache identity |
| [MCP panel sources](../mcp/README.md) | `mcp/*.generated.mjs` |
| Private UI source | `supabase/functions/journey-beta/release.mjs` |
| Public packager | `dist/pocket-live/release.json` and its candidate files |

Some mirrored assets are tracked historical inputs. Review `git diff` after a
build; do not discard unexpected tracked changes without checking their owner.
The [scripts guide](../scripts/README.md) details the packaging order.

## Before review

```sh
npm run verify
npm run test:database
git diff --check
```

The database suite is isolated PostgreSQL/WASM and does not target your linked
project. It is separate from `verify` because it is slower. Optional browser
checks need their own setup; see [Testing](TESTING.md).

Keep screenshots, exports, test output, deployment receipts and downloaded live
baselines in ignored `output/` or `tmp/`. No build or test command above deploys
the site or applies production migrations.
