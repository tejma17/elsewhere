import {createNotificationHandler} from './handler.mjs';
import {notificationFirestore} from './firebase.mjs';
const reader=Deno.env.get('SHAREPENNY_NOTIFICATION_READER')||'';
let senderPromise:Promise<import('jsr:@negrel/webpush@0.5.0').ApplicationServer>|undefined;
const sender=()=>senderPromise||=(async()=>{
  const webpush=await import('jsr:@negrel/webpush@0.5.0');
  const keys=await webpush.importVapidKeys(JSON.parse(Deno.env.get('SHAREPENNY_NOTIFICATION_VAPID_KEYS')||'{}'),{extractable:false});
  return webpush.ApplicationServer.new({vapidKeys:keys,contactInformation:'mailto:sharepenny.app@gmail.com'});
})().catch(error=>{senderPromise=undefined;throw error;});
Deno.serve(createNotificationHandler({
  config:{enabled:Deno.env.get('SHAREPENNY_NOTIFICATIONS_ENABLED')==='true',supabaseUrl:Deno.env.get('SUPABASE_URL'),serviceKey:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),firebaseKey:Deno.env.get('SHAREPENNY_FIREBASE_KEY'),readerConfigured:!!reader,senderConfigured:!!Deno.env.get('SHAREPENNY_NOTIFICATION_VAPID_KEYS'),workerSecret:Deno.env.get('SHAREPENNY_NOTIFICATION_WORKER_SECRET'),publicKey:Deno.env.get('SHAREPENNY_NOTIFICATION_PUBLIC_KEY'),siteUrl:'https://sharepenny.web.app',origins:(Deno.env.get('SHAREPENNY_NOTIFICATION_ORIGINS')||'').split(',').filter(Boolean)},
  db:notificationFirestore({credentials:reader}),prepare:sender,
  send:async(subscription:{endpoint:string;keys:{p256dh:string;auth:string}},payload:Record<string,unknown>)=>{
    await (await sender()).subscribe(subscription).pushTextMessage(JSON.stringify(payload),{ttl:86400});
  }
}));
