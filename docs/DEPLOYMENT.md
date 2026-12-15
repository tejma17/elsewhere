# Deployment

Building this project does not deploy it. Use the existing Firebase and
Supabase projects unless intentionally creating a separate environment.
The local project name is `elsewhere`; the existing Firebase project ID
`plantrips` is an infrastructure identifier, not a repository name.

1. Run `npm ci`, `npm run verify` and the relevant database tests.
2. Configure ignored `public/config.js` with public backend settings. Follow
   [Google Drive](GOOGLE_DRIVE.md), [MCP](MCP.md), notification and checklist
   setup guides for server-side secrets and provider configuration.
3. Apply only pending SQL migrations in filename order. There are historical
   gaps in numbering; do not replay previously applied data migrations.
4. Build the Edge Function artifacts before deploying functions that import
   generated modules. A private-beta deployment requires the matching CSP
   hash generated in `firebase.json`.
5. Review a concrete release before publishing. Do not deploy all local
   drafts over a site another contributor is updating.

For a guarded public release, provide a reviewed eight-file manifest to the
existing publisher:

```sh
POCKET_LIVE_RELEASE=dist/pocket-live/release.json node scripts/deploy-pocket-live.mjs inspect
POCKET_LIVE_RELEASE=dist/pocket-live/release.json node scripts/deploy-pocket-live.mjs prepare
```

Review the prepared manifest, then use the same environment variable with
`publish <prepared-manifest>`. The tool rejects a concurrent Hosting release
and retains a rollback base. Keep receipts and downloaded baselines outside
Git. Use `preserveHostingConfig: true` for a release that must keep the exact
current Hosting configuration.

Never commit Firebase CLI credentials, Supabase access/database credentials,
service-account files, OAuth secrets, private VAPID keys or linked-project
state. The public Supabase publishable/anon key is not a service-role key.
