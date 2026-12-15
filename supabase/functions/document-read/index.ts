import { createDocumentReadHandler } from "./handler.mjs";
Deno.serve(createDocumentReadHandler({
  supabaseUrl: Deno.env.get("SUPABASE_URL"),
  publishableKey: Deno.env.get("SUPABASE_ANON_KEY"),
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  clientId: Deno.env.get("GOOGLE_CLIENT_ID"),
  clientSecret: Deno.env.get("GOOGLE_CLIENT_SECRET"),
  encryptionKey: Deno.env.get("DRIVE_TOKEN_KEY"),
}));
