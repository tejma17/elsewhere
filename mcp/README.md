# AI connector and provider packages

This directory contains connector resources, planning guidance, browser panels
and distribution metadata. The authenticated server lives in
[supabase/functions/mcp/](../supabase/functions/mcp/index.ts), not in a local
Node process. Connecting an AI client does not require an AI API key in this app.

## Source map

| Source | Purpose |
| --- | --- |
| [planning-guide.mjs](planning-guide.mjs) | Canonical planning, management and save/review guidance |
| [planning-discovery.mjs](planning-discovery.mjs) | Structured discovery questions before planning |
| [trip-capabilities.mjs](trip-capabilities.mjs) | Trip controls exposed to the connector |
| [place-coordinates.mjs](place-coordinates.mjs), [trip-covers.mjs](trip-covers.mjs) | Bounded location/cover support |
| [document-upload.mjs](document-upload.mjs), [document-reader.mjs](document-reader.mjs) | Document operation helpers |
| `upload-app.js`, `read-app.js` | MCP Apps browser panel source |
| `upload-resource.mjs`, `read-resource.mjs` | Panel resource descriptors |
| `package-upload-app.mjs`, `package-read-app.mjs` | Self-contained panel bundlers |
| [publication.json](publication.json), [package.mjs](package.mjs) | Provider metadata and distribution-kit packaging |
| [packages/](packages/) | Provider-specific manifests, skills and instructions |
| [gateway/](gateway/README.md) | Optional public hostname gateway |
| [review/](review/REVIEWER_SETUP.md) | Reviewer setup, scenarios and recording outline |

## Local workflow

```sh
npm run build:mcp
```

This uses dependencies from root `node_modules/` and writes ignored
`read-app.generated.mjs` / `upload-app.generated.mjs`. Build them before a
service that imports them is packaged or deployed. Do not hand-edit the output.

For provider distribution, review `publication.json`, then run:

```sh
node mcp/package.mjs
```

This optional command writes ZIPs and readiness/checksum files under
`dist/plugins/`. It also regenerates provider package files and
[the standalone planning prompt](../docs/features/TRAVEL_PLANNING_PROMPT.md).
Review those tracked diffs. Do not change generated provider copies instead of
their canonical planning source. Packaging does not submit a marketplace
listing or certify a host integration.

## Request flow and access

An AI host discovers the endpoint, obtains user-delegated authorization, then
calls a registered tool. The endpoint validates the caller and uses that
person's database authority. Discovery being public does not make trip tools
public. Tool progress and operation receipts are separate concerns: progress
helps the host show work, while receipts support safe retry/recovery.

Document panels use short-lived upload/reader capabilities. Keep file bytes,
refresh tokens and privileged credentials out of model-visible tool results.
Host support for inline resources and progress varies; local tests do not
certify every AI client's behavior.

Read [connector setup](../docs/integrations/MCP.md),
[capabilities](../docs/integrations/MCP_CAPABILITIES.md) and
[provider publishing](../docs/integrations/MCP_PUBLISHING.md). Tests are mapped
in [tests/README.md](../tests/README.md).
