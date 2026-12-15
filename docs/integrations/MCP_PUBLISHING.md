# Publish elsewhere for ChatGPT, Claude and Gemini

Prepared 1 November 2026. These are three distribution paths to the same authenticated, provider-neutral MCP. No marketplace submission, account creation, reviewer credential provisioning, video recording or live-host certification is performed by the packaging script.

## Deliverables and rebuild

- `dist/plugins/elsewhere-chatgpt-1.3.0.zip`: portable Agent Plugins manifest, two skills, MCP/OAuth configuration, icons and license.
- `dist/plugins/elsewhere-claude-1.3.0.zip`: Claude manifest, the same skills, remote `.mcp.json`, README, icons and license. Its unpacked folder is ready to put in your own GitHub repository for directory review.
- `dist/plugins/elsewhere-publishing-kit-1.3.0.zip`: this guide, corrected prompt, review cases, reviewer-data instructions, recording outline and optional hostname gateway.
- `mcp/packages/gemini/`: copy-ready Google Connected Console worksheet and 512×512 icon. This is **not** an invented Gemini plugin ZIP/import format. Gemini receives discovery questions through `plan_trip`, with detailed guidance also available through `get_planning_guide` and server instructions.
- `mcp/planning-guide.mjs`: canonical planning/management guidance, reused in both skill packages and the MCP tool. `docs/features/TRAVEL_PLANNING_PROMPT.md` is its readable standalone version.
- `supabase/migrations/020_trip_context.sql`: membership-protected, versioned destination context and research storage. The website consumes it for artwork/colours and Planning notes & sources.

Edit **mcp/publication.json** first. Publisher/contact fields come from the site's existing public legal pages. Confirm they match the verified publishing identity. Set the final MCP URL and issuer, public Claude repository URL and a real recording URL when available. No secrets belong in this file or the ZIPs.

~~~sh
node mcp/package.mjs
~~~

The distribution script uses Node built-ins and Python's ZIP library. The website has a separate [static build pipeline](../../scripts/README.md), with no deployed Node server. This command writes ZIPs, `READINESS.json` and `SHA256SUMS`; it also regenerates provider package files and the standalone planning prompt. Review tracked diffs after running it. Rebuild after changing the guide, endpoint or listing details. The license allows installation/use of this plugin with the service while reserving other rights; review it if you want a different distribution license. No backend code, service-role keys, Google secrets or user files are included in the plugin ZIPs.

## One-time service activation

1. Reconcile current pending migrations using the [migration guide](../../supabase/migrations/README.md), then build and release the affected website/functions. The early 019/020 migrations introduced MCP/context but are not the complete current contract. See [MCP setup](MCP.md) for OAuth, consent URLs and signing requirements.
2. Keep user-delegated OAuth mandatory and retain database/storage membership/privacy rules. Use `openid profile` identity scopes, recognizing that they are **not** per-trip data restrictions. The existing connection delegates the signed-in user's account permissions under RLS; only trusted clients should be connected. There is no new read-only/per-trip OAuth sandbox.
3. Establish the final public MCP hostname. Public OpenAI/Google submission needs challenge files on the MCP hostname, which the default Supabase function path cannot host at its root. Use **mcp/gateway/** or another controlled HTTPS origin; set **MCP_RESOURCE_URL** to that same public endpoint and retain the real Supabase issuer. Update publication.json and rebuild. Do not change the resource URL just in the ZIP.
4. Test OAuth discovery, 401 challenges, account selection/consent, tool discovery, an approved plan/context import, version conflicts, retry receipts, unauthorized membership, private references and a human-only removal review. Local tests do not establish provider acceptance or that live fares are accessible.

~~~sh
supabase functions deploy mcp --project-ref YOUR_PROJECT_REF --no-verify-jwt --use-api
firebase deploy --only hosting
~~~

The gateway flag is paired with authentication **inside** the function; do not remove the OAuth middleware. No model API key is required. Search/weather/booking information comes from the selected AI host's available tools. The connector does not guarantee live inventory, paid travel API access, global transport coverage or date-specific forecasts outside a real forecast window. It does not book or pay.

## ChatGPT

1. Private pilot: ChatGPT Plugins → Add custom MCP server → enter the final endpoint, select OAuth, connect and invoke elsewhere in a fresh supported chat. Connect your own account first, then use the seeded reviewer account. Availability varies by account/workspace/surface. [Quickstart](https://developers.openai.com/plugins/quickstart)
2. Open the [Plugins portal](https://platform.openai.com/plugins), select the owning organization/project and complete individual/business developer identity verification. Upload the ChatGPT ZIP using the remote MCP/With MCP flow. Include MCP in the first submission; adding it later to a skills-only listing is not supported by the current flow.
3. Inspect Metadata & Skills. In MCPs, connect the declared server, complete its exact domain challenge, finish OAuth and inspect tool scans. The manifest declares DCR and the issuer/resource; no client secret is in the package. If you choose a pre-registered client instead, use the exact portal callback and enter a required secret privately in the portal.
4. Supply accessible seeded reviewer credentials privately. The package includes six positive and four negative cases; run them with that account and record the results. Provide the completed demonstration recording, release notes, public support/privacy/terms URLs and country availability.
5. Resolve required findings, submit for review, and choose Publish after approval. A generated ZIP is not an approved listing. Updates to skills/metadata require a new package version; hosted-tool changes have their own scans. [Submission and requirements](https://developers.openai.com/plugins/deploy/submission)

## Claude

1. Private pilot: on an eligible account, Customize → Plugins → Add → Upload plugin; upload the Claude ZIP. Open its Connectors tab and connect elsewhere through OAuth. For a connector-only pilot, add the same remote URL through custom Connectors. The package has no local executables, hooks or subagents.
2. Public plugin: publish the **contents of mcp/packages/claude/** in a public GitHub repository, with `.claude-plugin/plugin.json`, root `.mcp.json`, skills, README and LICENSE intact. A README and license are included. Set repositoryUrl in publication.json and rebuild. Do not push app secrets or the whole application merely to publish this folder.
3. Validate in Claude's developer portal and, if installed, `claude plugin validate PATH_TO_CLAUDE_PACKAGE`. Test actual chat/supported mobile and account-linking behaviour. No live model-eval CLI runs are required by our packager.
4. Submit the repository as a plugin bundle through Claude's directory submission portal. A single MCP connector is another supported submission path, but does not include packaged skills. Follow its review/identity/testing prompts; paid developer/account eligibility currently applies to plugin publication. [Package format and private testing](https://claude.com/docs/plugins/build), [Directory publication](https://claude.com/resources/articles/build-plugins-for-claude)

## Gemini Apps

1. Gemini Apps consumes a cloud-hosted MCP connected app; do not upload the ChatGPT/Claude ZIP or claim a universal plugin installer. The advertised `plan_trip` tool prepares up to three missing discovery questions before research and a detailed itinerary. It reuses provided answers; `get_planning_guide` retains the shared detailed workflow. Refresh a custom connection’s schema (or reconnect) after an owner deployment and use a new chat. Registered apps require a new console version with tool sync/review as applicable; Google snapshots tools and server instructions. Actual host behaviour still needs live testing.
2. For an eligible private pilot use the current custom-app/Developer Mode path. Account/country/product rollout restrictions apply. For publication, apply for available Connected Apps Platform access and use [Google Connected Console](https://connected.google.com/). [Platform](https://developers.google.com/connected-apps), [MCP guide](https://developers.google.com/connected-apps/mcp/)
3. Use the listing.json worksheet: description under 30 words, at least three capabilities and example prompts, 512×512 PNG, public website/privacy/terms, remote MCP endpoint. Choose the correct category carefully: Google states it cannot be changed later for that app.
4. Complete the MCP-host challenge at `/.well-known/google-connected-apps`, using the exact JSON downloaded from the console. The optional gateway serves it. Select **User-delegated Authorization Code**, register the exact generated callbacks, and use supported DCR or a dedicated pre-registered OAuth client. Do not select machine-to-machine or remove authentication.
5. Authenticate for discovery, sync tools and review write confirmations. Location context is not needed by these tools, so do not request precise location. Add the developer/reviewer test accounts and eligibility-approved testers. Run the review scenarios, configure countries/languages/products and submit for Google's review/publication. Google snapshots tools per version; maintain the approved schema and use a new version for changes as directed by its console. [Registration steps](https://developers.google.com/connected-apps/gpc/perform-the-steps)

## Review materials and remaining owner actions

See **mcp/review/REVIEWER_SETUP.md**, **test-cases.json**, **VIDEO_WALKTHROUGH.md** and generated **dist/plugins/READINESS.json**. Each portal needs real, seeded reviewer access; OpenAI/Google do not accept an inaccessible MFA-dependent account. The app is Google-only today: confirm a reviewer-compatible login with each provider before submission. No hidden auth bypass or demo production credential is created here.

A video URL, public Claude repository, final hostname verification, developer identity/country selections, and actual per-host test results must come from the owner and provider portals. No placeholder URLs are declared as completed recordings or published repositories. All materials are prepared for those steps; the directory listings are not submitted by this work.
