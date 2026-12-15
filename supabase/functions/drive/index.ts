import { createDriveHandler } from "./handler.mjs";

// No browser receives these secrets. Native Fetch + Web Crypto; no packages.
const handler = createDriveHandler({
  supabaseUrl: Deno.env.get("SUPABASE_URL"),
  publishableKey: Deno.env.get("SUPABASE_ANON_KEY"),
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  clientId: Deno.env.get("GOOGLE_CLIENT_ID"),
  clientSecret: Deno.env.get("GOOGLE_CLIENT_SECRET"),
  encryptionKey: Deno.env.get("DRIVE_TOKEN_KEY"),
  origins: (Deno.env.get("APP_ORIGINS") || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
});
Deno.serve(handler);
