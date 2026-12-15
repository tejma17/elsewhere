# Architecture

Elsewhere deploys browser assets to Firebase Hosting; Node is a development
and packaging tool, not an application server. Native ES modules in `public/js`
own data access and business handlers. `beta/` adapts their presentation into
the approved mobile and desktop UI. Its historical directory name does not
mean that these files are only used on `/beta`.

Supabase Auth supplies the signed-in identity. Database functions and RLS
enforce membership, roles, private documents/checklists and version conflicts.
UI visibility is not an authorization boundary. Private-beta assets are
served by an authenticated, owner-checked Edge Function.

The Drive gateway uses the uploader's restricted `drive.file` grant. OAuth
secrets and encrypted refresh-token handling stay in server-side services.
The browser must never receive service-role keys or OAuth client secrets.

Expenses can use Elsewhere's ledger or the linked SharePenny service. Retain
their separate ownership and permissions. The shared SharePenny modules in
`supabase/functions/_shared/sharepenny/` are a vendored source snapshot, allowing
the build and Edge Functions to work without a sibling repository.

MCP handles authenticated planning and trip operations using the same access
boundaries. Manual prompt/import planning remains available without an AI
connection. Generated MCP document panels are created from `mcp/*-app.js`.

The PWA caches the public shell and account-scoped offline data using the
existing service worker and browser storage modules. Build or deployment
changes must preserve notification routing, authentication exclusions and
private-beta isolation.
