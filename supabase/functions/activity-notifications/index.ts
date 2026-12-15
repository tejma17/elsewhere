import { createEventMailer } from './email.mjs';
import { createActivityHandler } from './handler.mjs';
// Reuse the site's existing Web Push identity. Never expose private keys in the browser.
let senderPromise: Promise<import('jsr:@negrel/webpush@0.5.0').ApplicationServer> | undefined;
const getSender = () => senderPromise ||= (async () => {
  const push = await import('jsr:@negrel/webpush@0.5.0');
  const vapidKeys = await push.importVapidKeys(JSON.parse(Deno.env.get('CHECKLIST_VAPID_KEYS') || '{}'), {extractable:false});
  return push.ApplicationServer.new({vapidKeys,contactInformation:Deno.env.get('CHECKLIST_VAPID_CONTACT') || 'https://elsewhere.web.app'});
})().catch(error=>{senderPromise=undefined;throw error;});
const mailer=createEventMailer({apiKey:Deno.env.get('BREVO_API_KEY'),senderEmail:Deno.env.get('ACTIVITY_EMAIL_FROM'),senderName:'elsewhere',siteUrl:Deno.env.get('ACTIVITY_SITE_URL')||'https://elsewhere.web.app'});
Deno.serve(createActivityHandler({
  emailConfigured:mailer.configured,sendEmail:mailer.send,checkEmail:mailer.inspect,
  secret:Deno.env.get('CHECKLIST_CRON_SECRET'),supabaseUrl:Deno.env.get('SUPABASE_URL'),serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),prepare:getSender,
  send:async(subscription:{endpoint:string;keys:{p256dh:string;auth:string}},payload:Record<string,unknown>)=>{
    const sender=await getSender();await sender.subscribe(subscription).pushTextMessage(JSON.stringify(payload),{ttl:3600});
  },
}));
