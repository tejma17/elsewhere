# Optional public MCP hostname

Provider publishing verifies the MCP hostname. A Supabase project function URL does not let this app serve files at `https://PROJECT.supabase.co/.well-known/...`. This optional small Cloudflare Worker gives you a controlled HTTPS hostname while the existing Supabase function still authenticates every tool call. It has no database/Drive credentials and does not call an AI API.

1. Create a Worker in Cloudflare's dashboard and use worker.mjs as its module source. Choose the appropriate free plan and monitor its limits. No local Node application is required. A `workers.dev` hostname can be used for a pilot; confirm each provider accepts the final hostname during its verification flow. Use your own custom hostname if required. Do not promise approval based only on local tests.
2. Add these Worker variables (public configuration):

   - `UPSTREAM_MCP_URL`: `https://YOUR_PROJECT_REF.supabase.co/functions/v1/mcp`
   - `PUBLIC_MCP_URL`: `https://YOUR_CONTROLLED_HOST/mcp` — exactly `/mcp`, with no query/trailing slash.
   - `VERIFICATION_FILES_JSON`: initially `{}`; set the exact challenges shown by the provider portals. Example shape, replace the values:

   ~~~json
   {"/.well-known/openai-apps-challenge":"EXACT_OPENAI_TOKEN","/.well-known/google-connected-apps":"{\"verification_tokens\":[\"EXACT_GOOGLE_TOKEN\"]}"}
   ~~~

   An additional provider can use an exact, single-file `/.well-known/NAME` path when its portal instructs you to. Do not guess a Claude verification path. Verification tokens are served publicly by design; this setting must never contain access tokens, OAuth secrets or credentials.
3. In Supabase, change **MCP_RESOURCE_URL** to the same `PUBLIC_MCP_URL`, keep **MCP_AUTH_ISSUER** as the project's `/auth/v1` issuer, and redeploy the MCP. Keep `verify_jwt=false` at the gateway level; the in-function OAuth middleware still authenticates data requests. OAuth login/consent remains on the existing Supabase/website flow.
4. Set the same final URL in `mcp/publication.json`, rebuild the ZIPs, and use it in each portal. Do this before submitting: provider listings may restrict later hostname changes.
5. Check the public discovery URL `/mcp/oauth-protected-resource` and the standard `/.well-known/oauth-protected-resource/mcp` alias: `resource` must equal the public `/mcp` URL and `authorization_servers` must contain the actual Supabase issuer. The Worker rejects mismatched resource metadata instead of silently rewriting it. OAuth authorization-server discovery happens on that advertised issuer.
6. Verify the exact challenge URLs are public HTTP 200, without redirects. OpenAI expects plain text with the exact token; Google expects its JSON `verification_tokens` array. Complete domain verification, then authenticated tool discovery and a real account-linking test in each provider. Do not turn authentication off to get a scan to pass.

Only MCP requests and narrowly named verification files are routed. Cookies/other site headers are not forwarded; bearer tokens go only to the configured Supabase project over HTTPS. Redirects are not followed, responses are not cached, POST size is bounded, and no tokens or request bodies are logged by this code. Configure your host's own logging/privacy settings consistently. A Worker adds its provider to the data path; disclose it in your privacy notice before enabling it.

This is an optional deployment artifact, not a deployed service. The application remains a static Firebase website plus its managed Supabase function. Provider quotas and eligibility still apply.

Cloudflare Free currently allows 100,000 Worker requests per day with a 10 ms CPU allowance per invocation; do not assume unlimited hosting. Stay on its Free plan and monitor both it and Supabase separately. [Cloudflare limits](https://developers.cloudflare.com/workers/platform/limits/)
