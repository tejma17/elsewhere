# Troubleshooting

Start from the repository root, supported Node version and a complete `npm ci`.
Do not change remote configuration to fix a local packaging problem.

| Symptom | Check and next action |
| --- | --- |
| `EBADENGINE` or SDK/runtime errors | Run `node --version`; use Node 22+ and reinstall with `npm ci` |
| Missing `esbuild`, MCP SDK or PGlite | Run `npm ci` at the root; no global/sibling dependency directory is required |
| Missing `config.js` or `firebase.json` | Run `npm run setup`; compare existing files with templates if already present |
| Missing generated MCP or beta import | Run the full `npm run build`, not a raw service entry |
| Edits do not appear | Rebuild and refresh; `npm run dev` does not watch source files |
| Old PWA UI persists | Check the loaded hashed asset and service-worker state in the browser; unregister/clear only a disposable local development origin if needed |
| Local app asks the owner to finish connecting it | Supabase URL/key must be both configured or both empty |
| Sign-in redirects to the wrong place | Check backend Site URL and allowed exact callback origin/port against the local public config |
| `/beta` fails on local preview | It needs the authenticated owner Edge Function; use `/` for the public design |
| Drive reports reconnect required | Check the account's Drive connection and the Drive operator guide; do not broaden OAuth to full Drive access |
| Stale-edit/409 response | Refresh the affected entity and retry against its current version; do not bypass the conflict check |
| A test requests `PGLITE_MODULE` | Use `npm run test:database` or the focused-run example in Testing |
| A release-artifact test skips | Read its required artifact setting; skips do not verify a historical live bundle |
| A moved guide appears missing | Use the documentation index; features, integrations, operations and reports have separate folders |

## A blank page or startup loader that never finishes

1. Check terminal build errors and the browser console/network panel.
2. Confirm `public/index.html` and its referenced hashed assets were produced
   together. Do not hand-edit a hash or copy one bundle from another release.
3. Check the local Hosting CSP and its private-beta hash if testing `/beta`.
4. Confirm relative imports with `npm run check`.
5. Reproduce on an isolated local browser origin before clearing storage that
   may contain a person's local plans or offline documents.

## A backend failure

Identify whether the failure is in Auth, a database RPC, an Edge Function or
an external provider. Capture status, safe error code, time and affected
operation; omit tokens, invitation codes, private file links and document data.
Use the [function catalogue](../supabase/functions/README.md) and latest SQL
definition to trace it. A UI error alone does not establish that a migration
is missing or that a provider is down.

The [operations guides](README.md#operations-and-evidence) cover delivery and
worker setup. Reapplying migrations, regenerating encryption keys or running
setup SQL is not a generic troubleshooting step.
