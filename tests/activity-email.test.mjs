import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createEventMailer,eventEmail,describeDevice} from '../supabase/functions/activity-notifications/email.mjs';
import {createActivityHandler} from '../supabase/functions/activity-notifications/handler.mjs';
globalThis.crypto??=webcrypto;
const id='11111111-1111-4111-8111-111111111111',trip='22222222-2222-4222-8222-222222222222';
const job={id,trip_id:trip,category:'expenses',event_type:'expense_updated',trip_name:'Pune <script>bad</script>',title:'Expense updated\r\nInjected header',body:'Alex updated “Dinner <img src=x onerror=bad>”.'};
test('event emails escape user text, link only to the configured site and address one verified recipient',async()=>{
 let call;
 const mailer=createEventMailer({apiKey:'test-server-only',senderEmail:'alerts@example.test',fetcher:async(url,init)=>{call={url,init,data:JSON.parse(init.body)};return Response.json({messageIds:['provider-id']},{status:201});}});
 assert.equal(mailer.configured,true);assert.deepEqual(await mailer.send(job,'traveller@example.test'),{status:'sent',provider_id:'provider-id'});
 assert.equal(call.url,'https://api.brevo.com/v3/smtp/email');assert.equal(call.init.headers['api-key'],'test-server-only');
 assert.deepEqual(call.data.messageVersions,[{to:[{email:'traveller@example.test'}]}]);assert.equal(call.data.headers.idempotencyKey,id);
 assert(!call.data.htmlContent.includes('<script>'));assert(!call.data.htmlContent.includes('<img src=x'));assert(call.data.htmlContent.includes('&lt;script&gt;'));assert(!/[\r\n]/.test(call.data.subject));
 assert(call.data.htmlContent.includes(`/trips/${trip}?tab=expenses`));assert(call.data.htmlContent.includes('/notifications#email-settings'));
 assert(!JSON.stringify(call.data).includes('test-server-only'));
 assert.match(eventEmail({...job,category:'account',trip_id:null}).htmlContent,/\/connections/);
 assert.throws(()=>eventEmail(job,'https://user:password@example.test'),/HTTPS/);
 assert.throws(()=>eventEmail({...job,trip_id:'javascript:bad'}),/valid trip/);
});
test('only definite quota refusals retry; uncertain sends are never blindly replayed',async()=>{
 for(const [response,expected] of [
  [new Response('',{status:429,headers:{'Retry-After':'3600'}}),{status:'retry',retry_seconds:3600}],
  [Response.json({code:'not_enough_credits'},{status:400}),{status:'retry',retry_seconds:86400}],
  [Response.json({code:'unauthorized',message:'We have detected you are using an unrecognised IP address 203.0.113.24'},{status:401}),{status:'retry',retry_seconds:300}],
  [Response.json({error:'secret provider detail'},{status:503}),{status:'uncertain'}],
  [Response.json({error:'invalid sender'},{status:400}),{status:'failed'}],
  [Response.json({}, {status:201}),{status:'uncertain'}],
 ]){
  const mailer=createEventMailer({apiKey:'test',senderEmail:'alerts@example.test',fetcher:async()=>response});assert.deepEqual(await mailer.send(job,'traveller@example.test'),expected);
 }
 const down=createEventMailer({apiKey:'test',senderEmail:'alerts@example.test',fetcher:async()=>{throw Error('network secret');}});assert.deepEqual(await down.send(job,'traveller@example.test'),{status:'uncertain'});
 const missing=createEventMailer({});assert.equal(missing.configured,false);await assert.rejects(missing.send(job,'traveller@example.test'),/not configured/);
});
test('worker checks opt-out/provider ownership at dispatch and mail survives an unrelated push failure',async()=>{
 const calls=[],sent=[];
 const handler=createActivityHandler({secret:'test-owner',supabaseUrl:'https://example.test',serviceKey:'test-service',prepare:async()=>{throw Error('No VAPID key');},emailConfigured:true,sendEmail:async(record,address)=>{sent.push({id:record.id,address});return {status:'sent',provider_id:'accepted'};},fetcher:async(url,init)=>{
  const args=JSON.parse(init.body);calls.push({name:url.split('/').at(-1),args});
  if(url.endsWith('ew_claim_activity_push'))return Response.json([{id:'synthetic-push'}]);
  if(url.endsWith('ew_claim_activity_email'))return Response.json([job,{...job,id:trip}]);
  if(url.endsWith('ew_activity_email_sendable'))return Response.json(args.p_id===id?{email:'traveller@example.test'}:null);
  return new Response(null,{status:204});
 }});
 const result=await handler(new Request('https://example.test',{method:'POST',headers:{Authorization:'Bearer test-owner'}}));
 const body=await result.json();assert.equal(result.status,503);assert.deepEqual(body.email,{processed:2,sent:1,deferred:0,uncertain:0,failed:0,cancelled:1});
 assert.deepEqual(sent,[{id,address:'traveller@example.test'}]);assert(calls.some(c=>c.name==='ew_finish_activity_email'&&c.args.p_id===trip&&c.args.p_status==='cancelled'));
 assert(!JSON.stringify(body).includes('traveller@example.test'));
});
test('without provider setup the worker never claims email jobs',async()=>{
 const calls=[];const handler=createActivityHandler({secret:'test',supabaseUrl:'https://example.test',serviceKey:'service',send:async()=>{},fetcher:async(url)=>{calls.push(url);return Response.json([]);}});
 const res=await handler(new Request('https://example.test',{method:'POST',headers:{Authorization:'Bearer test'}}));assert.equal(res.status,200);assert(!calls.some(url=>url.includes('activity_email')));
});
test('account creation and sign-in emails keep trusted device details and required-email copy',()=>{
 const data={occurred_at:'2026-11-11T18:35:00Z',ip:'203.0.113.24',user_agent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/142.0.0.0 Safari/537.36'};
 assert.deepEqual(describeDevice(data.user_agent),{device:'Computer · macOS',browser:'Chrome 142'});
 for(const event_type of ['account_created','account_signed_in']){
   const content=eventEmail({id,category:'account',event_type,account_details:data});
   assert.match(content.htmlContent,/Chrome 142/);assert.match(content.textContent,/203\.0\.113\.24/);assert.match(content.textContent,/cannot be turned off/);
   assert(!content.htmlContent.includes('Manage email preferences'));
 }
});
test('private provider inspection exposes only readiness flags and never sends mail or returns account secrets',async()=>{
 const calls=[];
 const mailer=createEventMailer({apiKey:'test-private-key',senderEmail:'alerts@example.test',fetcher:async(url,options)=>{
  calls.push({url,options});
  return Response.json(url.endsWith('/account')?{relay:{enabled:true},email:'owner@example.test',marketingAutomation:{key:'must-stay-private'}}:{senders:[{email:'alerts@example.test',active:true,id:12,name:'Private sender'}]});
 }});
 const result=await mailer.inspect();assert.deepEqual(result,{configured:true,account:{http_status:200,transactional_enabled:true},sender:{http_status:200,found:true,active:true}});
 assert(calls.every(call=>!call.options.body&&!call.url.endsWith('/smtp/email')));assert(!JSON.stringify(result).includes('example.test'));assert(!JSON.stringify(result).includes('must-stay-private'));
 const blocked=createEventMailer({apiKey:'test-key',senderEmail:'alerts@example.test',fetcher:async()=>Response.json({code:'unauthorized',message:'We have detected you are using an unrecognised IP address 203.0.113.24 with key private-key'},{status:401})});
 assert.deepEqual(await blocked.inspect(),{configured:true,account:{http_status:401,reason:'ip_restricted'}});
 let checks=0;const handler=createActivityHandler({secret:'owner-only',supabaseUrl:'https://example.test',serviceKey:'service-only',checkEmail:async()=>{checks++;return result;},fetcher:async()=>{throw Error('No queue access expected');}});
 const request=secret=>new Request('https://example.test/activity-notifications/check-email',{method:'POST',headers:{Authorization:'Bearer '+secret}});
 assert.equal((await handler(request('wrong'))).status,401);assert.equal(checks,0);
 assert.deepEqual(await (await handler(request('owner-only'))).json(),{email_configuration:result});assert.equal(checks,1);
});
test('trip deletion emails link to the trip list, never the deleted workspace',()=>{
 const content=eventEmail({...job,category:'settings',event_type:'trip_deleted',title:'Trip deleted',body:'This trip was deleted.'});
 assert(content.htmlContent.includes('href="https://elsewhere.web.app/trips"'));
 assert(content.htmlContent.includes('View your trips'));
 assert(!content.htmlContent.includes(`/trips/${trip}`));
});
