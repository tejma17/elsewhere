import { createReminderHandler } from "./handler.mjs";

// Only the managed function receives VAPID private keys and the service credential.
let senderPromise: Promise<import("jsr:@negrel/webpush@0.5.0").ApplicationServer> | undefined;
const getSender = () => senderPromise ||= (async () => {
  const webpush = await import("jsr:@negrel/webpush@0.5.0");
  const vapidKeys = await webpush.importVapidKeys(JSON.parse(Deno.env.get("CHECKLIST_VAPID_KEYS") || "{}"), { extractable: false });
  return webpush.ApplicationServer.new({ vapidKeys, contactInformation: Deno.env.get("CHECKLIST_VAPID_CONTACT") || "https://elsewhere.web.app" });
})().catch(error => { senderPromise=undefined; throw error; });
const handler = createReminderHandler({
  secret: Deno.env.get("CHECKLIST_CRON_SECRET"),
  supabaseUrl: Deno.env.get("SUPABASE_URL"),
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  prepare: getSender,
  send: async (subscription: { endpoint:string; keys:{ p256dh:string; auth:string } }, payload:Record<string,unknown>) => {
    const sender = await getSender();
    await sender.subscribe(subscription).pushTextMessage(JSON.stringify(payload), { ttl: 3600 });
  },
});
Deno.serve(handler);
