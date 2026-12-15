import test from 'node:test';
import assert from 'node:assert/strict';
import {activityDb} from './fixtures/activity-db.mjs';
const {db,as,sql,rpc}=await activityDb();
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333';
for(const [id,name] of [[A,'Alex'],[B,'Jamie'],[C,'Noor']])await sql('insert into auth.users(id,raw_user_meta_data,email,email_confirmed_at) values($1,$2,$3,now())',[id,{full_name:name},name+'@example.test']);
await as(A);const trip=await rpc('create_trip',{p_data:{name:'Batch trip',destinations:'Pune',start_date:'2031-01-01',end_date:'2031-01-03',timezone:'Asia/Kolkata',currency:'INR'}});
await sql('insert into public.participants(trip_id,user_id) values($1,$2)',[trip,B]);
const sub={endpoint:'https://fcm.googleapis.com/fcm/send/batch-test',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}};
await as(B);await rpc('activity_push',{p_endpoint:sub.endpoint,p_subscription:sub,p_enabled:true});
let place,entry,first;
test('separate AI/UI transactions create one quiet batch with initial/final place changes',async()=>{
 await as(A,{ai:true});place=await rpc('save_place',{p_trip:trip,p_data:{title:'Temple',category:'attractions'}});
 entry=await rpc('save_entry',{p_trip:trip,p_data:{place_id:place,date:'2031-01-01',time:'09:00',notes:'Morning'}});
 let row=(await sql('select * from public.entries where id=$1',[entry]))[0];
 await as(A,{ai:true});await rpc('save_entry',{p_trip:trip,p_id:entry,p_version:row.version,p_data:{place_id:place,date:'2031-01-02',time:'11:00',notes:'Afternoon'}});
 await as(B);let items=(await rpc('activity_inbox',{p_category:'itinerary'})).items;assert.equal(items.length,1);first=items[0].id;
 const detail=await rpc('activity_detail',{p_id:first});assert.equal(detail.changes.length,1);assert.equal(detail.changes[0].before,null);assert.equal(detail.changes[0].after.date,'2031-01-02');assert.equal(detail.changes[0].after.time,'11:00:00');assert.equal(detail.actor_name,'Alex');
 const notices=await sql("select recipient_id from public.activity_notifications where event_type='plan_updated'");assert.deepEqual(new Set(notices.map(n=>n.recipient_id)),new Set([A,B]),'AI changes echo to the actor but never an outsider');
 assert.equal((await sql('select public.ew_claim_activity_push() jobs'))[0].jobs.length,0,'quiet summaries cannot be delivered early');
 const pending=(await sql('select j.retry_at=n.deliver_after same from elsewhere_private.activity_push_deliveries j join public.activity_notifications n on n.id=j.notification_id where n.id=$1',[first]))[0];assert.equal(pending.same,true);
 await as(B);await rpc('activity_inbox',{p_read:[first]});
 row=(await sql('select * from public.entries where id=$1',[entry]))[0];await as(A);await rpc('save_entry',{p_trip:trip,p_id:entry,p_version:row.version,p_data:{place_id:place,date:'2031-01-02',time:'11:00',notes:'More detail in the same burst'}});
 await as(B);items=(await rpc('activity_inbox',{p_category:'itinerary'})).items;assert.equal(items.length,1,'reading a draft cannot split an ongoing AI batch');assert.equal(items[0].id,first);assert.equal(items[0].read_at,null);
 assert.equal((await sql('select changes,change_count from public.activity_notifications where id=$1',[first]))[0].changes.length,0,'large routine details stay off the Realtime inbox row');
});
test('a delivered/expired batch is immutable and later changes start another summary',async()=>{
 await sql("update public.activity_notifications set deliver_after=now()-interval '1 second' where event_type='plan_updated'");
 await sql("update elsewhere_private.activity_push_deliveries set retry_at=now()-interval '1 second'");
 const jobs=(await sql('select public.ew_claim_activity_push() jobs'))[0].jobs;assert(jobs.some(job=>job.notification_id===first));
 let row=(await sql('select * from public.entries where id=$1',[entry]))[0];await as(A);await rpc('save_entry',{p_trip:trip,p_id:entry,p_version:row.version,p_data:{place_id:place,date:'2031-01-03',time:'12:00',notes:'Noon'}});
 await as(B);const notices=(await rpc('activity_inbox',{p_category:'itinerary'})).items;assert.equal(notices.length,2);
 const old=await rpc('activity_detail',{p_id:first});assert.equal(old.changes[0].after.date,'2031-01-02');
 const latest=await rpc('activity_detail',{p_id:notices.find(n=>n.id!==first).id});assert.equal(latest.changes[0].before.date,'2031-01-02');assert.equal(latest.changes[0].after.date,'2031-01-03');
});
test('rollback leaves no partial update, and outsiders cannot read details or batch queues',async()=>{
 await as(A);const version=(await db.query('select version from public.entries where id=$1',[entry])).rows[0].version;
 await db.exec('begin');await rpc('save_entry',{p_trip:trip,p_id:entry,p_version:version,p_data:{place_id:place,date:'2031-01-01',notes:'Should roll back'}});await db.exec('rollback');
 await as(B);const notices=(await rpc('activity_inbox',{p_category:'itinerary'})).items;const latest=await rpc('activity_detail',{p_id:notices.find(n=>n.id!==first).id});assert.equal(latest.changes[0].after.date,'2031-01-03');
 await as(C);await assert.rejects(rpc('activity_detail',{p_id:first}),/no longer available/);await assert.rejects(db.query('select public.ew_claim_activity_push()'),/permission denied/);
 await assert.rejects(db.query("select elsewhere_private.ew_batch_plan_change(null,null,'itinerary','entries','fake','fake',null,null)"),/permission denied/);
});
test('trip details share the routine batch while native financial changes remain individual and immediately claimable',async()=>{
 await as(A);const version=(await db.query('select version from public.trips where id=$1',[trip])).rows[0].version;
 // Use the same reviewed write boundary as UI/MCP; the trigger sees only safe fields.
 await sql("update public.trips set name='Updated batch trip' where id=$1",[trip]);
 await as(B);const notices=(await rpc('activity_inbox')).items.filter(n=>n.event_type==='plan_updated'&&n.id!==first);assert.equal(notices.length,1);
 const detail=await rpc('activity_detail',{p_id:notices[0].id});assert(detail.changes.some(c=>c.entity==='trips'&&c.after.name==='Updated batch trip'));
 await as(A);const expense=await rpc('save_expense',{p_trip:trip,p_data:{title:'Dinner',date:'2031-01-01',payer_id:A,currency:'INR',base_currency:'INR',original_minor:10000,rate:'1',method:'equal',split_input:{[A]:1,[B]:1},notes:''}});
 const row=(await sql('select * from public.expenses where id=$1',[expense]))[0];
 await as(A);await rpc('save_expense',{p_trip:trip,p_id:expense,p_version:row.version,p_data:{title:'Dinner',date:'2031-01-01',payer_id:A,currency:'INR',base_currency:'INR',original_minor:12000,rate:'1',method:'equal',split_input:{[A]:1,[B]:1},notes:'Corrected'}});
 await as(B);const finance=(await rpc('activity_inbox',{p_category:'expenses'})).items;assert.equal(finance.length,2);
 const change=await rpc('activity_detail',{p_id:finance.find(n=>n.event_type==='expense_updated').id});assert.equal(change.changes[0].before.original_minor,10000);assert.equal(change.changes[0].after.original_minor,12000);
 const jobs=(await sql('select public.ew_claim_activity_push() jobs'))[0].jobs;assert.equal(jobs.filter(j=>j.category==='expenses').length,2);
});
test('record snapshots allow only relevant display fields, never credentials or private-file identifiers',async()=>{
 const rows=await sql("select elsewhere_private.ew_activity_snapshot('trips',$1) safe",[{name:'Trip',invite_code:'secret',token_cipher:'secret',banner_document_id:'private',currency:'INR'}]);assert.deepEqual(rows[0].safe,{name:'Trip',currency:'INR'});
 const merged=(await sql("select elsewhere_private.ew_merge_activity_change($1,$2) merged",[[{key:'a',before:{time:'09:00'},after:{time:'10:00'}}],{key:'a',before:{time:'10:00'},after:{time:'11:00'}}]))[0].merged;assert.equal(merged.length,1);assert.equal(merged[0].before.time,'09:00');assert.equal(merged[0].after.time,'11:00');
});
test('continuous routine edits have a 15-minute ceiling and a fully reverted burst produces no push',async()=>{
 await as(A);const id=await rpc('create_trip',{p_data:{name:'Deadline trip',destinations:'Pune',start_date:'2031-02-01',end_date:'2031-02-02',timezone:'Asia/Kolkata',currency:'INR'}});
 await sql('insert into public.participants(trip_id,user_id) values($1,$2)',[id,B]);
 const edit=async(before,after)=>sql("select elsewhere_private.ew_batch_plan_change($1,$2,'settings','trips','test-key','Trip details',$3,$4)",[id,A,before,after]);
 await edit({name:'First'},{name:'Second'});
 const n=(await sql("select id from public.activity_notifications where trip_id=$1 and event_type='plan_updated'",[id]))[0];
 await sql("update public.activity_notifications set created_at=now()-interval '14 minutes',deliver_after=now()+interval '1 minute' where id=$1",[n.id]);
 await edit({name:'Second'},{name:'Third'});
 assert.equal((await sql("select deliver_after=created_at+interval '15 minutes' capped from public.activity_notifications where id=$1",[n.id]))[0].capped,true);
 await edit({name:'Third'},{name:'First'});
 const reverted=(await sql('select change_count from public.activity_notifications where id=$1',[n.id]))[0];assert.equal(reverted.change_count,0);
 await sql("update public.activity_notifications set deliver_after=now()-interval '1 second' where id=$1",[n.id]);
 await sql("update elsewhere_private.activity_push_deliveries set retry_at=now()-interval '1 second' where notification_id=$1",[n.id]);
 assert(!(await sql('select public.ew_claim_activity_push() jobs'))[0].jobs.some(j=>j.notification_id===n.id));
});
test.after(()=>db.close());
