# Deployment

Building this project does not deploy it. Use the existing Firebase and
Supabase projects unless intentionally creating a separate environment.
The local project name is `elsewhere`; the existing Firebase project ID
`plantrips` is an infrastructure identifier, not a repository name.

## Prepare the change

1. Run `npm ci`, `npm run verify` and the relevant database tests. Review the
   named source changes and the complete candidate diff against a fresh live
   baseline; a local checkout may contain other unfinished work.
2. Configure ignored `public/config.js` with public backend settings. Follow
   [Google Drive](integrations/GOOGLE_DRIVE.md), [MCP](integrations/MCP.md), notification and checklist
   setup guides for server-side secrets and provider configuration.
3. Reconcile remote migration history and apply only pending SQL. Historical
   prefixes 023, 024 and 036 have duplicate versions; see the
   [migration guide](../supabase/migrations/README.md). Do not replay repairs or
   assume a generic CLI push safely bootstraps that legacy history.
4. Build the Edge Function artifacts before deploying functions that import
   generated modules. A private-beta deployment requires the matching CSP
   hash generated in `firebase.json`.
5. Review a concrete release before publishing. Do not deploy all local
   drafts over a site another contributor is updating.

## Public Hosting promotion

The standard public packager creates `dist/pocket-live/release.json`, an
eight-file promotion manifest. It overlays an **existing** site and preserves
unrelated assets. It is not a complete first-deployment inventory: a fresh site
also needs the reviewed static assets, runtime browser libraries, config and
Hosting rules in `public/`/the Hosting template.

The publisher uses the Firebase CLI's local sign-in and targets the existing
Elsewhere site. Read the script and inspect the target before operating it;
repository naming does not rename a cloud project. With authorized project
access and a reviewed candidate:

```sh
POCKET_LIVE_RELEASE=dist/pocket-live/release.json node scripts/deploy-pocket-live.mjs inspect
POCKET_LIVE_RELEASE=dist/pocket-live/release.json node scripts/deploy-pocket-live.mjs prepare
```

`inspect` is read-only. `prepare` uploads and finalizes an unpublished cloud
version and writes a prepared-manifest path; it is a remote write even though
visitors do not see it yet. Review its changed files, base version and Hosting
configuration before publication.

Use the same `POCKET_LIVE_RELEASE` with `publish <prepared-manifest>` to activate
the reviewed version. The tool rejects a concurrent Hosting release, verifies
candidate bytes and retains a rollback base. `rollback <prepared-manifest>`
restores that base only if the expected candidate is still current. If another
contributor releases meanwhile, inspect a fresh baseline and prepare again;
do not bypass the guard.

Keep receipts and downloaded baselines outside Git. Use
`preserveHostingConfig: true` in a reviewed release manifest when it must retain
the exact current Hosting configuration.

## Private beta and backend

The private route needs the matching generated `journey-beta/release.mjs` and
beta CSP hash. Releasing only one can break loading. Follow the relevant
function-specific guide for backend secrets and authorization; do not deploy
every service just because it is present in this repository. Provider MCP
directory publication is separate from the endpoint deployment.

## Verify the result

Read back the active Hosting version and file hashes, test the affected public
and private routes, then check auth/callback, service worker updates and the
relevant feature on phone and desktop. For SQL/services, verify permissions and
safe error behavior using an approved test account. Record what was checked
and what remains unverified; a successful upload is not a complete visual or
integration check.

Never commit Firebase CLI credentials, Supabase access/database credentials,
service-account files, OAuth secrets, private VAPID keys or linked-project
state. The public Supabase publishable/anon key is not a service-role key.
