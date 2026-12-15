import { createSharePennyHandler } from './handler.mjs';
Deno.serve(createSharePennyHandler({
  supabaseUrl:Deno.env.get('SUPABASE_URL'),
  publishableKey:Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  encryptionKey:Deno.env.get('SHAREPENNY_TOKEN_KEY'),
  firebaseKey:Deno.env.get('SHAREPENNY_FIREBASE_KEY'),
  firebaseProject:Deno.env.get('SHAREPENNY_FIREBASE_PROJECT')||'sharepenny',
  notificationsEnabled:Deno.env.get('SHAREPENNY_NOTIFICATIONS_ENABLED')==='true',
  notificationWorkerSecret:Deno.env.get('SHAREPENNY_NOTIFICATION_WORKER_SECRET'),
  sharepennyOrigin:Deno.env.get('SHAREPENNY_SITE_URL')||'https://sharepenny.web.app',
  origins:(Deno.env.get('APP_ORIGINS')||'https://elsewhere.web.app,https://elsewhere.firebaseapp.com').split(',').map(x=>x.trim()).filter(Boolean),
}));
