import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {activityDb} from './fixtures/activity-db.mjs';
import {DemoStore} from '../public/js/store.js';
import {normalizeChecklistItem} from '../public/js/checklist.js';
import {checklistView} from '../public/js/checklist-view.js';
globalThis.crypto??=webcrypto;
const {db,as,sql,rpc}=await activityDb();
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333';
for(const [id,name]of [[A,'Alex'],[B,'Jamie'],[C,'Noor']])await sql('insert into auth.users(id,raw_user_meta_data)values($1,$2)',[id,{full_name:name}]);
await as(A);const trip=await rpc('create_trip',{p_data:{name:'Privacy test',destinations:'Goa',start_date:'2031-01-01',end_date:'2031-01-03',timezone:'Asia/Kolkata',currency:'INR'}});
await sql('insert into public.participants(trip_id,user_id) values($1,$2)',[trip,B]);
const save=(data,id,version)=>rpc('save_checklist',{p_trip:trip,p_data:data,...(id?{p_id:id,p_version:version}:{})});
let shared,privateA,privateB;
test('private tasks are owner-only through both table RLS and snapshots, including for a trip admin',async()=>{
 await as(A);shared=await save({title:'Shared packing'});privateA=await save({title:'A private',notes:'Only A',private:true});
 await as(B);privateB=await save({title:'B private',notes:'Only B',private:true});
 assert.deepEqual(new Set((await db.query('select id from public.checklist_items where trip_id=$1',[trip])).rows.map(r=>r.id)),new Set([shared,privateB]));
 assert.deepEqual(new Set((await rpc('snapshot',{p_trip:trip})).checklist.map(r=>r.id)),new Set([shared,privateB]));
 await as(A);assert.deepEqual(new Set((await rpc('snapshot',{p_trip:trip})).checklist.map(r=>r.id)),new Set([shared,privateA]));
 await as(C);assert.equal((await db.query('select * from public.checklist_items where trip_id=$1',[trip])).rows.length,0);await assert.rejects(rpc('snapshot',{p_trip:trip}),/not available|not a member|access/i);
});
test('guessed IDs, completion, removal review and visibility hijacking cannot reach another person’s private task',async()=>{
 await as(A);await assert.rejects(save({completed:true},privateB,1),/no longer available/);
 await assert.rejects(save({deleted:true},privateB,1),/no longer available/);
 await assert.rejects(rpc('mcp_write',{p_operation:crypto.randomUUID(),p_action:'prepare_removal',p_trip:trip,p_id:privateB,p_version:1,p_data:{action:'remove_record',kind:'checklist'}}),/unavailable/);
 await as(B);await assert.rejects(save({private:true},shared,1),/no longer available/);
 // Ordinary shared edits remain supported; spoofed ownership is ignored.
 await save({title:'Shared, edited',created_by:B},shared,1);
 assert.equal((await sql('select created_by,private from public.checklist_items where id=$1',[shared]))[0].created_by,A);
});
test('reordering uses only visible tasks, preserves hidden versions, and rejects hidden IDs or stale versions',async()=>{
 await as(B);const before=(await sql('select version,position from public.checklist_items where id=$1',[privateA]))[0];
 await as(B);await rpc('reorder_checklist',{p_trip:trip,p_ids:[privateB,shared],p_versions:[1,2]});
 assert.deepEqual((await sql('select version,position from public.checklist_items where id=$1',[privateA]))[0],before);
 await as(B);await assert.rejects(rpc('reorder_checklist',{p_trip:trip,p_ids:[privateA,shared],p_versions:[1,3]}),/changed/);
 await assert.rejects(rpc('reorder_checklist',{p_trip:trip,p_ids:[privateB,shared],p_versions:[1,3]}),/changed/);
});
test('a member can remove their own private task, and only its creator can share it',async()=>{
 await as(B);await save({deleted:true},privateB,2);
 await as(A);await save({private:false},privateA,1);
 await as(B);assert((await rpc('snapshot',{p_trip:trip})).checklist.some(r=>r.id===privateA));
 await assert.rejects(save({private:true},privateA,2),/no longer available/);
 await as(A);await save({private:true},privateA,2);
 await as(B);assert(!(await rpc('snapshot',{p_trip:trip})).checklist.some(r=>r.id===privateA));
});
test('private reminders are claimed only for the owner, including stale pending deliveries',async()=>{
 const now=new Date(),date=now.toISOString().slice(0,10),time=now.toISOString().slice(11,16);
 for(const [user,suffix]of [[A,'a'],[B,'b']]){await as(user);await rpc('register_checklist_push',{p_trip:trip,p_subscription:{endpoint:'https://fcm.googleapis.com/fcm/send/privacy-'+suffix,keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}}});}
 await as(A);const item=await save({title:'Private reminder',private:true,due_date:date,due_time:time,timezone:'UTC',remind_before_minutes:0});
 // Freeze only test timing, keeping all real SQL joins and claim guards.
 await sql("update elsewhere_private.checklist_push_trips set enabled_at=now()-interval '1 hour'");
 await sql("insert into elsewhere_private.checklist_deliveries(item_id,revision,device_id) select c.id,c.reminder_revision,d.id from public.checklist_items c cross join elsewhere_private.checklist_push_devices d where c.id=$1 and d.user_id=$2",[item,B]);
 const jobs=(await sql('select public.ew_claim_checklist_reminders() jobs'))[0].jobs;
 assert.equal(jobs.filter(j=>j.item_id===item).length,1);assert(jobs.find(j=>j.item_id===item).subscription.endpoint.endsWith('privacy-a'));
 await as(B);assert(!(await rpc('activity_inbox')).items.some(item=>JSON.stringify(item).includes('Private reminder')));
});
test('trip reset previews exclude others’ private tasks and resetting does not remove them',async()=>{
 await as(B);privateB=await save({title:'B private survives shared reset',private:true});
 await as(A);const preview=await rpc('preview_trip_reset',{p_trip:trip,p_scope:'all'});
 const mine=(await rpc('snapshot',{p_trip:trip})).checklist.length;assert.equal(preview.counts.checklist,mine);
 await rpc('reset_trip',{p_trip:trip,p_scope:'all',p_token:preview.token});
 const row=(await sql('select deleted from public.checklist_items where id=$1',[privateB]))[0];assert.equal(row.deleted,false);
});
test('local/demo privacy mirrors the server, and private metadata is validated and labelled',async()=>{
 assert.throws(()=>normalizeChecklistItem({title:'Task',private:'true'}),/who can see/);
 const store=new DemoStore(),id=[...store.snapshots.keys()][0];store.snapshots.get(id).checklist=[];
 const privateId=await store.saveChecklist(id,{title:'Only me',private:true});
 const snapshot=await store.snapshot(id);assert.match(checklistView(snapshot),/checklist-private[^]*Only me/);
 store.user={id:B};assert(!(await store.snapshot(id)).checklist.some(r=>r.id===privateId));
 await assert.rejects(store.saveChecklist(id,{title:'Guess'},snapshot.checklist[0]),/no longer available/);
});
test.after(()=>db.close());
