# Developer and release tools

Run scripts from the repository root. Prefer the named npm commands; they
encode dependency order. Node scripts are development tools, not the web server.

## Supported daily commands

| Command | Effect |
| --- | --- |
| `npm run setup` | Create missing local config files from templates; never overwrite them |
| `npm run build` | Setup → integration bundles → MCP panels → public/private UI artifacts |
| `npm run build:integrations` | Bundle local SharePenny rules and MCP branding |
| `npm run build:mcp` | Bundle the upload and reader panels |
| `npm run build:web` | Build public hashed assets, manifest and private payload |
| `npm run build:beta` | Build private payload/CSP without promoting public output |
| `npm run dev` | Loopback static preview on port 4173; no automatic rebuild |
| `npm run check` | Syntax/import, Git exclusion and privileged-secret-pattern checks |
| `npm run docs:check` | Source documentation links, heading anchors and npm script references |
| `npm test` | Unit and mocked-service `.test.mjs` suites |
| `npm run test:database` | Isolated PGlite database suites |
| `npm run verify` | Full build, workspace/docs checks and unit suites |

## Packaging inputs and outputs

| Script | Main inputs | Main outputs |
| --- | --- | --- |
| [setup-local.mjs](setup-local.mjs) | Config/Hosting templates | Ignored local configuration |
| [package-sharepenny.mjs](package-sharepenny.mjs) | Local `_shared/sharepenny/domain.js` snapshot | Service `source-domain.mjs` bundle |
| [package-mcp-icons.mjs](package-mcp-icons.mjs) | MCP branding assets | Edge Function branding modules |
| [package-journey-beta.mjs](package-journey-beta.mjs) | Controller, adapters, CSS, base templates | Owner payload, beta asset copies, CSP in local `firebase.json` |
| [package-pocket-live.mjs](package-pocket-live.mjs) | Public variant of the same pipeline | Hashed JS/CSS, public shell/SW and `dist/pocket-live/release.json` |
| [preview.py](preview.py) | `public/` plus local Hosting headers | Loopback preview; no cloud calls by the server itself |
| [run-tests.mjs](run-tests.mjs) | Top-level test files | Unit/database selection and child Node test process |

The public release manifest contains eight reviewed files. It is a bounded
promotion over an existing Hosting baseline, not a complete fresh-site asset
inventory. Its source paths are local and must remain available through release.

## Operations, not local builds

- [deploy-pocket-live.mjs](deploy-pocket-live.mjs): `inspect` reads the live
  baseline, `prepare` uploads/finalizes an unpublished candidate, `publish`
  changes the active release, and `rollback` restores the prepared baseline.
  Preparation **does contact and write to cloud infrastructure**.
- `deploy-journey-beta.mjs` and scoped `deploy-*.mjs` scripts operate on
  existing remote functions/releases. Read the [deployment guide](../docs/DEPLOYMENT.md)
  and script before use; do not include them in routine development commands.
- `setup-*.sql` and `enable-activity-email.example.sql` are operator actions for
  jobs/configuration, not automatically applied migrations. Read the owning
  [operations guide](../docs/README.md#operations-and-evidence).

Other `package-*-update.mjs`, weather/layout/checklist and approved-beta packaging
scripts support historical scoped releases. They may need a particular live
baseline or older artifact. They are retained for their documented checks;
use the full build for a fresh checkout unless intentionally preparing a
reviewed scoped release. Shared release helpers are in [lib/](lib/).

## Optional previews

`preview-activity-email.mjs` writes local email previews to
`output/activity-email/`. `export-email-brand.cjs` requires a separate Playwright
environment and can regenerate tracked brand PNGs. Neither sends email.
`generate-reminder-keys.mjs` creates sensitive push key material only when
explicitly run; follow [the reminder setup](../docs/operations/CHECKLIST_REMINDERS.md)
and keep output private.

Keep downloads, receipts and screenshots under ignored `tmp/` or `output/`.
Do not add paths to a sibling checkout, global dependency cache or personal
home directory as required build inputs.
