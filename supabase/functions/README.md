# Edge Functions

Each service has an `index.ts` Deno entry that reads runtime settings and calls
a testable `handler.mjs` or service module. Do not add server secrets to browser
configuration. The gateway settings are in [config.toml](../config.toml);
handler authorization remains essential even when `verify_jwt` is false.

## Elsewhere services

| Directory | Responsibility | Access boundary |
| --- | --- | --- |
| [drive/](drive/index.ts) | Upload/download lifecycle and Drive account connection | Verifies app identity and file/trip permissions; encrypted provider grants stay server-side |
| [mcp/](mcp/index.ts) | OAuth discovery, AI tool registration and caller-scoped operations | Public discovery; OAuth middleware and caller-scoped database access for tools |
| [mcp-upload/](mcp-upload/index.ts) | Document upload capability flow | Short-lived, single-file capabilities and server-side validation |
| [document-read/](document-read/index.ts) | Document text/reader capability flow | Expiring, single-document access; not a public document store |
| [journey-beta/](journey-beta/index.ts) | Serve private UI payload | Gateway JWT plus verified session and owner check |
| [checklist-reminders/](checklist-reminders/index.ts) | Scheduled checklist Web Push | Dedicated worker secret and server-side due-item rules |
| [activity-notifications/](activity-notifications/index.ts) | Activity push/email processing | Dedicated delivery authorization; recipient/privacy rules in handler and SQL |

For MCP, `tools.mjs` owns tool definitions, `service.mjs` operation behavior,
`progress.mjs` progress delivery and `handler.mjs` endpoint wiring. Browser
panels and provider packages live in [mcp/](../../mcp/README.md).

## SharePenny services

These services share infrastructure with Elsewhere but have separate account,
ledger and privacy contracts. A trip member is not automatically entitled to
all linked expense, receipt, balance or payment-history data.

| Directory | Responsibility |
| --- | --- |
| [sharepenny/](sharepenny/index.ts) | Account/group connection, lifecycle and expense bridge |
| [sharepenny-mcp/](sharepenny-mcp/index.ts) | SharePenny AI/OAuth tools and delegated account access |
| [sharepenny-notifications/](sharepenny-notifications/index.ts) | Push/inbox delivery and private worker flow |
| [sharepenny-metrics/](sharepenny-metrics/index.ts) | Bounded usage counters and owner dashboard |
| [sharepenny-recurring/](sharepenny-recurring/README.md) | Recurring schedules and dispatch |
| [sharepenny-spending/](sharepenny-spending/index.ts) | Connected spending/OAuth behavior |
| [_shared/](./_shared/) | Security helpers and the pinned shared financial/scheduling source snapshot |

The shared snapshot is intentional. Do not replace it with a sibling project's
current code without reviewing financial behavior and the corresponding tests.
`sharepenny/source-domain.mjs` is bundled from
[_shared/sharepenny/domain.js](_shared/sharepenny/domain.js); regenerate it using
`npm run build:integrations` after changing its source.

## Changing a service

1. Read its `index.ts` for settings and dependencies, then its handler's request
   parser, identity checks and error mapping.
2. Trace the RPCs/private state it uses into the latest migrations.
3. Keep handlers dependency-injectable and test with synthetic requests.
4. Check expiry, replay, ownership and error behavior for capability endpoints.
5. Rebuild generated imports before deploying the affected function.

Build/test dependencies are pinned in the root package and Deno `npm:` imports
where used. Keep matching SDK versions aligned. See
[Testing](../../docs/TESTING.md), [Configuration](../../docs/CONFIGURATION.md)
and [Deployment](../../docs/DEPLOYMENT.md).
