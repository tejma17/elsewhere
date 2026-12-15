import {createRecurringHandler} from './runtime.mjs';
Deno.serve(createRecurringHandler({
 supabaseUrl:Deno.env.get('SUPABASE_URL'),serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
 encryptionKey:Deno.env.get('SHAREPENNY_TOKEN_KEY'),firebaseKey:Deno.env.get('SHAREPENNY_FIREBASE_KEY'),
 firebaseProject:Deno.env.get('SHAREPENNY_FIREBASE_PROJECT')||'sharepenny',
 siteUrl:Deno.env.get('SHAREPENNY_SITE_URL')||'https://sharepenny.web.app',
 workerSecret:Deno.env.get('SHAREPENNY_RECURRING_WORKER_SECRET'),
 notificationsEnabled:Deno.env.get('SHAREPENNY_NOTIFICATIONS_ENABLED')==='true',
 notificationWorkerSecret:Deno.env.get('SHAREPENNY_NOTIFICATION_WORKER_SECRET'),
}));
