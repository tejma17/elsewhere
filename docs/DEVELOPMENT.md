# Development

Use `npm ci` with the committed lockfile. Dependencies use exact versions;
no build imports may point outside this repository.

`npm run setup` creates `public/config.js` and `firebase.json` from their
templates only when those files are absent. It never overwrites local setup.
Browser configuration contains public endpoint/publishable values only.
Server credentials belong in the deployment platform's secret store.

`npm run build` packages shared expense rules and MCP branding, builds the two
MCP document panels, then creates the public PWA and the private-beta payload.
The public build excludes the owner colour studio and sample warning.

Generated files are intentionally ignored:

- `dist/`, `public/pocket-assets/`, public index/connections/service-worker files
- `firebase.json` with the generated private-beta CSP hash
- `supabase/functions/journey-beta/release.mjs`
- `mcp/*.generated.mjs`

Source templates are `beta/base-index.html`, `beta/base-sw.js`,
`firebase.template.json` and `public/config.example.js`.

Run `npm test` for unit and mocked-service checks. Run
`npm run test:database` separately for ephemeral PostgreSQL/WASM tests; these
do not use the production database. Optional browser tests and email-brand
export helpers require Playwright via `PLAYWRIGHT_MODULE` and, where needed,
`CHROME_BIN`. They are not part of the default verification command.

Keep screenshots, local test output, deployment receipts and downloaded live
baselines in ignored `output/` or `tmp/`, never in the source tree.
