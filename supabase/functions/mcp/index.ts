import { createMcpHandler, McpServer } from "npm:@modelcontextprotocol/server@2.4.0";
import { z } from "npm:zod@4.6.7";
import { pipeline } from "npm:@supabase/middleware@1.0.0";
import { withOAuthProtectedResource, withSupabase } from "npm:@supabase/server@1.9.2";
import { createMcpEndpoint } from "./handler.mjs";

// Only public endpoint configuration is needed. All requests run as the caller;
// this function does not use the service-role key or any Google/AI credential.
const resourceUrl = Deno.env.get("MCP_RESOURCE_URL");
const siteUrl = Deno.env.get("MCP_SITE_URL");
const issuer = Deno.env.get("MCP_AUTH_ISSUER") || `${Deno.env.get("SUPABASE_URL")}/auth/v1`;
if (!resourceUrl || !siteUrl) {
  Deno.serve(() => new Response(JSON.stringify({ error: "The connector is not configured yet. Open elsewhere to continue." }), { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }));
} else {
  Deno.serve(createMcpEndpoint({
    createMcpHandler, McpServer, z, resourceUrl, siteUrl,
    origins: (Deno.env.get("MCP_BROWSER_ORIGINS") || "https://chatgpt.com,https://claude.ai,https://gemini.google.com").split(",").map((s) => s.trim()).filter(Boolean),
    withAuthorization: (handler) => pipeline([
      withOAuthProtectedResource({ resourceServer: resourceUrl, authorizationServer: issuer }),
      withSupabase({ auth: "user" }),
    ], handler),
  }));
}
