import { createMcpUploadHandler } from "./handler.mjs";
// Reuses the existing Drive service settings. The MCP server itself never sees
// Google credentials. Each request needs a valid, single-document capability.
Deno.serve(createMcpUploadHandler({
  supabaseUrl: Deno.env.get("SUPABASE_URL"),
  publishableKey: Deno.env.get("SUPABASE_ANON_KEY"),
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  clientId: Deno.env.get("GOOGLE_CLIENT_ID"),
  clientSecret: Deno.env.get("GOOGLE_CLIENT_SECRET"),
  encryptionKey: Deno.env.get("DRIVE_TOKEN_KEY"),
}));
