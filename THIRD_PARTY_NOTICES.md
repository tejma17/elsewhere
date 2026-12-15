# Third-party notices

Browser dependencies are checked in under `public/vendor/` with their
licences. `public/vendor/manifest.json` records versions, source archives and
integrity metadata. Preserve those notices when updating vendored files.

Fonts, provider icons and destination artwork retain their accompanying
licences and attribution files under `public/assets/` and `public/beta-assets/`.
User-selected photographs retain their original source/author information.

Development dependencies are pinned in `package.json` and `package-lock.json`.
MCP panel builds retain the MCP Apps licence files under `mcp/assets/`.

`supabase/functions/_shared/sharepenny/` and `mcp/assets/sharepenny-icon.png`
retain the existing Elsewhere financial-rule snapshot and MCP logo; the recurring helper was copied from the SharePenny project on 15 December 2026 to remove
cross-checkout build and runtime dependencies. They are first-party integration
sources, not a newly assigned third-party open-source licence. Coordinate
financial-rule updates with the SharePenny source and run the integration tests.
