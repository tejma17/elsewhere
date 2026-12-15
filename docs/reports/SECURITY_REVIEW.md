# Git-readiness security review

Scope: local source/configuration packaging, dependency locking, credential
patterns and repository exclusions on 15 December 2026. This is not a full
application penetration test or verification of production configuration.

Guided by CodeGuard: hardcoded-credentials, supply-chain-security,
privacy-data-protection and devops-ci-cd-containers.

### Security Report

**Vulnerable validation dependency**
- **Issue**: Zod versions below 4.6.6 can exhaust memory while validating oversized constrained collections ([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)).
- **Location**: `package.json`, `package-lock.json`, `supabase/functions/mcp/index.ts`, `supabase/functions/sharepenny-mcp/index.ts`.
- **Severity**: High.
- **Status**: Remediated in this local project.
- **Action**: Pin Zod 4.6.7 in the project and matching Edge Function imports. Check the final dependency set with npm audit.
- **Residual risk**: No production deployment was performed. Deploy the reviewed updated functions separately; local cleanup does not change a deployed service.

**Accidental publication of local configuration and private evidence**
- **Issue**: Repository packaging could include local provider configuration, linked-project state or private release/test evidence.
- **Location**: `.gitignore`, `public/config.js`, Firebase/Supabase CLI state, old `tmp/` and release audit directories.
- **Severity**: Informational.
- **Status**: Prevented.
- **Action**: Keep local configuration ignored, commit empty/example templates, move historical workspace artifacts to a private archive outside the repository, and scan Git candidate files without printing matched credential values. No privileged secret literals were identified in those candidate files. PEM markers in verification code are parsers, not embedded private keys.
- **Residual risk**: Pattern scanning cannot prove the absence of every possible secret. Review staged files before publishing. The local archive is private and must not be uploaded with the repository.

**Cross-checkout build and runtime dependencies**
- **Issue**: Builds and managed functions depended on sibling project paths and unrecorded developer packages.
- **Location**: build/test scripts, trip icons/scenes, SharePenny integration rules and recurring helper.
- **Severity**: Informational.
- **Status**: Remediated.
- **Action**: Declare exact dependencies with a lockfile, move required artwork modules into the app, and retain the existing Elsewhere financial-rule snapshot locally. Do not silently update financial behavior from a newer SharePenny checkout.
- **Residual risk**: Shared financial-rule changes still require review and parity tests with SharePenny.
