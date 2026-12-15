# Security

Do not put credentials or private trip data in issues, pull requests, test
fixtures or screenshots. Contact the repository owner privately for a
security report; do not publish an exploit or a real account's records.

`public/config.js`, environment files, Firebase/Supabase CLI state, private
release evidence and generated bundles are excluded from Git. Browser config
may contain public endpoint/publishable values only. Store privileged keys,
OAuth secrets and worker secrets in the deployment platform's secret store.

Run `npm run check` before committing and `npm audit` when changing the lockfile.
These are focused checks, not a complete security audit. Backend authorization
must remain enforced by database RLS/RPC and Edge Functions.

See [the Git-readiness security review](docs/reports/SECURITY_REVIEW.md) for the scope of
this workspace preparation. No production secret rotation or deployment is
performed by a local build.
