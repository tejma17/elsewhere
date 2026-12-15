# Git readiness

Prepared on 15 December 2026. Project/package name: `elsewhere`; branch: `main`.
No remote repository was created, no files were pushed and no live service was
deployed or reconfigured.

## Cleanup

- Removed old design prototypes, temporary workspaces, browser captures, build
  caches, obsolete bundles and private deployment evidence from the project.
- Retained application source, managed services, all SQL migrations, tests,
  required artwork/fonts, pinned browser libraries and their licences.
- Moved reusable icons and terrain out of the deleted prototype directory.
- Replaced sibling-checkout imports with local integration sources and locked
  npm dependencies. Preserved the existing Elsewhere financial calculations.
- Replaced the historical README with setup, architecture, development,
  deployment and security documentation.
- Kept local runtime configuration ignored. Historical files and configuration
  have a verified private archive outside this Git repository.

The initial source commit contains 885 files, approximately 39.1 MiB. Generated
builds and `node_modules` are not included. Source metadata and this report can
increase the final count slightly.

## Verification

A fresh local Git clone, with no sibling project available at its relative
paths, was installed using `npm ci --ignore-scripts` and checked on Node 22.24.0:

| Check | Result |
| --- | --- |
| Public app, private-beta and MCP builds | Passed |
| Local imports, syntax and Git exclusions | Passed |
| Unit / mocked-service checks | 591 passed, 4 optional historical-release checks skipped |
| Isolated PostgreSQL/WASM checks | 67 passed |
| Dependency audit | No known vulnerabilities reported |
| Privileged credential patterns in Git candidates | None found |
| Working tree in the verified clone | Clean after building/testing |

Test maintenance replaced deleted prototype references, repaired outdated
module loading, froze a time-sensitive forecast fixture, and reused explicit
Supabase platform stubs for PGlite. Application migrations were not weakened
to make tests pass. No real account, trip, Drive file or database was changed.

See [the security review](SECURITY_REVIEW.md) for dependency remediation and
the limits of these checks. Existing production deployment state was not
changed or requalified by this cleanup.
