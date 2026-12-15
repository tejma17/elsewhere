# Configuration

There are three separate configuration layers. A setting being used by a local
server does not make it safe to publish in browser JavaScript.

| Layer | Location | Committed? |
| --- | --- | --- |
| Public browser defaults | [public/config.example.js](../public/config.example.js) | Yes, empty/example values |
| Local browser and Hosting configuration | `public/config.js`, `firebase.json` | No; created by `npm run setup` |
| Server credentials and linked-project state | Platform secret stores and local CLI state | No |

## Browser settings

Edit the ignored `public/config.js`, not the template, for a local backend.

| Field | Purpose | If absent |
| --- | --- | --- |
| `supabaseUrl` | Backend project endpoint | Local planning when the publishable key is also empty |
| `supabasePublishableKey` | Public Supabase browser key | Must be empty together with the URL; never use a service-role key |
| `geoapifyKey` | Public map/search integration key | Provider-backed search needs configuration; saved-location features have their own fallbacks |
| `checklistPushPublicKey` | Public VAPID key | Scheduled-push setup is incomplete; do not put the private VAPID key here |
| `mcpUrl` | Optional canonical connector URL | Derived from the Supabase URL when not supplied |

These values are delivered to browsers. Use provider origin restrictions where
supported. An empty Supabase URL with a nonempty key, or the reverse, is an
error. No cloud account is required for browser-local planning.

## Authenticated development backend

Use a separate development project for writes. Configure its schema using the
[migration guide](../supabase/migrations/README.md), then its identity provider,
allowed site origins and exact `/auth/callback` redirect URLs. Add only the
development origins you actually use, including the selected port.

Google Drive requires server-side setup in addition to browser sign-in; see
[Google Drive](integrations/GOOGLE_DRIVE.md). MCP requires its own OAuth resource
configuration; see [MCP setup](integrations/MCP.md). Completing browser config
alone does not provision either integration.

## Server settings

The source of truth for required variable names is each function's `index.ts`
and handler configuration. The [function catalogue](../supabase/functions/README.md)
points to those entries. Main groups include:

| Service | Configuration family | Setup |
| --- | --- | --- |
| Drive | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DRIVE_TOKEN_KEY`, `APP_ORIGINS` | [Drive operator guide](integrations/GOOGLE_DRIVE.md) |
| MCP | `MCP_RESOURCE_URL`, `MCP_SITE_URL`, optional issuer/origin overrides | [mcp/environment.example](../mcp/environment.example) |
| Reminders | Public/private VAPID pair and dedicated worker authorization | [Checklist reminders](operations/CHECKLIST_REMINDERS.md) |
| Activity/email | Worker authorization and delivery configuration | [Activity notifications](operations/ACTIVITY_NOTIFICATIONS.md) |
| SharePenny | Service-specific Firebase, OAuth and worker settings | Function `index.ts` files and [service map](../supabase/functions/README.md#sharepenny-services) |

Supabase supplies its runtime environment values. Privileged service keys,
OAuth secrets, refresh tokens, private push keys and worker secrets stay on the
server. Never paste them into docs, Git, frontend config or test fixtures.

## Hosting and build settings

[firebase.template.json](../firebase.template.json) is the versioned Hosting
template; `.firebaserc` retains the existing infrastructure identifiers.
The packager adds the private payload's exact CSP hash to ignored
`firebase.json`. Do not edit generated hashes by hand or relax CSP to work
around a packaging mismatch.

Changing templates does not update already-created local files. Compare and
merge template changes before rebuilding. For a release, separately review the
actual live Hosting configuration; see [Deployment](DEPLOYMENT.md).
