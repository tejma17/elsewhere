import test from 'node:test';
import assert from 'node:assert/strict';
import {activityDetailsMarkup,activityChangeSummary} from '../public/js/activity-details.js';
import {activityLink,activityDestination,pushActivityDestination} from '../public/js/activity-notifications.js';
import {eventEmail} from '../supabase/functions/activity-notifications/email.mjs';
import {readFile} from 'node:fs/promises';
const id='11111111-1111-4111-8111-111111111111',trip='22222222-2222-4222-8222-222222222222';
const notice={id,trip_id:trip,category:'itinerary',event_type:'plan_updated',title:'Trip plan updated',body:'Alex updated two places.',trip_name:'A quiet escape',created_at:'2031-01-01T12:00:00Z'};
test('inbox and email links identify the exact update, while device links open its trip section',async()=>{
 assert.equal(activityLink(notice),'/notifications?notice='+id);assert.equal(activityDestination(notice),'/trips/'+trip+'?tab=itinerary');
 assert.equal(activityLink({...notice,id:'invalid'}),activityDestination(notice));
 const content=eventEmail({...notice,notification_id:id});assert(content.htmlContent.includes('/notifications?notice='+id));
 for(const file of ['public/sw.js','beta/base-sw.js']){
  const sw=await readFile(new URL('../'+file,import.meta.url),'utf8');assert(sw.includes('data:{url:`/trips?push=${payload.id}`}'));assert(sw.includes('account!==payload.user_id'));
 }
});
test('phone taps resolve permission-checked activity and choose a trip tab by the underlying change',async()=>{
 for(const [category,entities,tab] of [['expenses',['expenses'],'expenses'],['itinerary',['places'],'places'],['itinerary',['places','entries'],'itinerary'],['documents',['documents'],'documents']]){
  const calls=[];
  const store={user:{id:'member'},rpc:async(name,args)=>{
   calls.push([name,args]);
   if(name==='activity_detail')return {notification:{...notice,category},changes:entities.map(entity=>({entity}))};
  }};
  assert.equal(await pushActivityDestination(store,id),'/trips/'+trip+'?tab='+tab);
  assert.deepEqual(calls,[['activity_detail',{p_id:id}],['activity_inbox',{p_read:[id]}]]);
 }
 const store={user:{id:'member'},rpc:async()=>{throw Error('Unavailable');}};
 assert.equal(await pushActivityDestination(store,id),'/trips');
});
test('a moved place clearly shows its original and final day/time, without inventing intermediate edits',()=>{
 const change={entity:'entries',label:'Temple',before:{date:'2031-01-01',time:'09:00:00',notes:'Before'},after:{date:'2031-01-02',time:'11:00:00',notes:'After'}};
 assert.match(activityChangeSummary(change),/Moved to/);
 const html=activityDetailsMarkup({notification:notice,actor_name:'Alex',changes:[change]},{destination:activityDestination(notice)});
 assert.match(html,/What changed/);assert.match(html,/09:00/);assert.match(html,/11:00/);assert.match(html,/Before/);assert.match(html,/After/);assert.match(html,/Open itinerary/);
 assert.doesNotMatch(html,/10:00/);assert.match(html,/All notifications/);
});
test('financial changes show exact currency values and names, including zero-decimal and three-decimal currencies',()=>{
 for(const [currency,before,after,expected] of [['INR',10000,12000,'120.00'],['JPY',100,120,'120'],['KWD',1000,1250,'1.250']]){
  const html=activityDetailsMarkup({notification:{...notice,category:'expenses'},trip_currency:currency,people:{[id]:'Jamie'},changes:[{entity:'expenses',label:'Dinner',before:{original_minor:before,currency,payer_id:trip},after:{original_minor:after,currency,payer_id:id}}]});
  assert(html.includes(expected));assert(html.includes('Jamie'));assert(!html.includes('>'+id+'<'));assert(html.includes('View expenses'));
 }
});
test('notes, labels and trip metadata are escaped; older notices explain missing history',()=>{
 const html=activityDetailsMarkup({notification:{...notice,title:'<script>bad</script>'},actor_name:'A & B',changes:[{entity:'places',label:'<img onerror=bad>',before:{notes:'<script>'},after:{notes:'& new'}}]});
 assert(!html.includes('<script>'));assert(!html.includes('<img'));assert(html.includes('&lt;script&gt;'));assert(html.includes('A &amp; B'));assert(html.includes('&amp; new'));
 const old=activityDetailsMarkup({notification:{...notice,event_type:'updated'},changes:[]});assert(old.includes('weren’t recorded'));
 const blank=activityDetailsMarkup({notification:notice,changes:[]});assert(!blank.includes('weren’t recorded'));
});

test('historical alerts show their original event time rather than the schema rollout time',()=>{
 const html=activityDetailsMarkup({notification:{event_type:'expense_updated',category:'expenses',title:'Expense updated',created_at:'2031-01-01T12:00:00Z',changed_at:'2032-06-15T12:00:00Z'},changes:[]});
 assert.match(html,/2031/);assert.doesNotMatch(html,/2032/);
});
