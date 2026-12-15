# Architecture

Elsewhere is a static progressive web app (PWA). Firebase Hosting serves the
browser files. Supabase provides authentication, Postgres and Edge Functions.
Node is a build/test tool, not a deployed application server. The browser uses
vanilla JavaScript ES modules; there is no React component tree.

## Runtime map

```mermaid
flowchart LR
  Hosting[Firebase Hosting] --> Browser[Browser PWA]
  Browser --> Auth[Supabase Auth]
  Browser --> DB[Postgres RPC and RLS]
  Browser --> Edge[Supabase Edge Functions]
  Browser --> Forecast[Weather and map providers]
  Edge --> DB
  Edge --> Drive[Uploader's Google Drive]
  Edge --> SharePenny[Linked SharePenny services]
  AI[Connected AI client] --> MCP[Authenticated MCP endpoint]
  MCP --> DB
```

This diagram shows responsibility, not every HTTP request. Document capability
endpoints, OAuth callbacks and scheduled workers each have their own checks;
see the [service catalogue](../supabase/functions/README.md).

## Browser layers

| Layer | Owner | Responsibility |
| --- | --- | --- |
| Controller | [app.js](../public/js/app.js) | Route state, delegated actions, loading and rendering lifecycle |
| Persistence | [store.js](../public/js/store.js) | Remote session/RPC calls, local planning store and account preparation |
| Domain | [domain.js](../public/js/domain.js) and feature helpers | Dates, amounts, itinerary operations and validation |
| Base views/dialogs | [views.js](../public/js/views.js), [dialogs.js](../public/js/dialogs.js) | Shared markup and form/action contracts |
| Live presentation | [beta/views.js](../beta/views.js), [beta/runtime.js](../beta/runtime.js) | Approved responsive shell, UI refinements, navigation and motion |
| Offline | [base-sw.js](../beta/base-sw.js), `public/js/offline-*.js` | Public shell and account-scoped cached content |

`createStore()` chooses a remote-backed planning session when the public
Supabase configuration is present, and browser-local planning otherwise.
It rejects half-configured backend settings. Browser-local planning does not
provide real collaboration, scheduled notifications or a server AI connector.

Views return markup; the controller and feature runtimes attach behavior using
existing `data-action` and `data-*` attributes. The live UI often refines the
base markup. Read both owners before changing a selector or handler contract.

## Why the live UI is in beta/

The approved Pocket design was developed as an adapter to the existing app.
It now ships publicly. `beta/` and `/beta` are related historically but do not
mean the same thing:

- **Source:** `beta/` owns the live layout, themes, weather, PDF and motion.
- **Public build:** bundles the controller with approved adapters and omits
  owner-only experiments. Dark-mode controls are currently disabled in that build.
- **Private route:** loads an authenticated, owner-checked payload from the
  `journey-beta` Edge Function. It is not a public static copy of owner tools.

The [packager](../scripts/package-journey-beta.mjs) redirects view, motion and
document-viewer imports and applies `beta/build-*.mjs` source transforms.
These transforms depend on recognizable controller blocks. An edit to
`app.js` can require a matching adapter change even when the base code still
parses. See [build adapters](../beta/README.md#build-adapters).

## A trip edit, end to end

1. The user submits a form or activates an action rendered by the trip view.
2. The delegated controller calls the store with the trip/entity identifier,
   changed values and expected version where the operation requires one.
3. The remote store sends the signed-in request to the relevant `ew_*` RPC.
4. SQL validates membership, role, data and version, then performs the write
   and its associated audit/notification work within the database contract.
5. The controller refreshes state and the live presentation renders it.
   A stale-edit conflict must lead to refresh/retry, not a silent overwrite.

The [backend map](../supabase/README.md) explains how places, scheduled entries,
transport, documents and expenses relate. RPCs are redefined across migrations;
read the latest definition, not just migration 001.

## Trust and privacy boundaries

- Supabase Auth supplies identity. RLS, RPCs and service handlers enforce
  access. Hidden buttons and CORS rules are not authorization boundaries.
- Drive uses the uploader's `drive.file` grant. OAuth secrets and encrypted
  refresh-token handling remain server-side. Shared app access is checked by
  the gateway; it does not make the Drive file public.
- Member trip links and read-only itinerary links are distinct contracts.
  Public itinerary/PDF projections must not expose a full trip snapshot,
  private attachments, balances or invitation secrets.
- Native Elsewhere expenses and linked SharePenny expenses have different
  ownership and visibility rules. The local shared-rule snapshot avoids a
  dependency on a sibling checkout; it is not permission to merge the ledgers.
- Offline data is account-scoped. Preserve sign-out/account-switch isolation,
  auth exclusions and private-beta isolation when changing caching.

Read [Configuration](CONFIGURATION.md) for settings and
[Security](../SECURITY.md) before touching credentials or data projections.

## Build and release boundary

`npm run build` first creates local configuration if missing, then packages
integration rules and MCP panels, then creates public hashed assets and the
private-beta payload. [Scripts](../scripts/README.md) documents inputs and
outputs. Nothing is deployed by this command.

The guarded public publisher promotes a bounded manifest over a checked live
baseline. Database migrations, Edge Function releases and provider-directory
publication are separate operations. Follow [Deployment](DEPLOYMENT.md).
