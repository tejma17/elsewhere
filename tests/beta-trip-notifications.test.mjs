import test from 'node:test';
import assert from 'node:assert/strict';
import {loadTripNotifications,tripNotificationsBody} from '../beta/trip-notifications.js';
import {handleBetaAction} from '../beta/actions.js';

const trip='11111111-1111-4111-8111-111111111111';
test('trip notifications query only the signed-in recipient and current trip with bounded retention and no new subscription',async()=>{
 const calls=[],rows=[{id:'one',trip_id:trip,title:'One'},{id:'elsewhere',trip_id:'other',title:'Never show'}];
 const query={};for(const name of ['select','eq','gte','order','limit'])query[name]=(...args)=>{calls.push([name,...args]);return name==='limit'?Promise.resolve({data:rows,error:null}):query;};
 const store={user:{id:'owner'},client:{from(name){calls.push(['from',name]);return query;},channel(){throw Error('Must not create duplicate realtime channels');}}};
 assert.deepEqual(await loadTripNotifications(store,trip,{now:new Date('2026-11-15T00:00:00Z')}),rows.slice(0,1));
 assert(calls.some(row=>row[0]==='eq'&&row[1]==='recipient_id'&&row[2]==='owner'));
 assert(calls.some(row=>row[0]==='eq'&&row[1]==='trip_id'&&row[2]===trip));
 assert(calls.some(row=>row[0]==='gte'&&row[1]==='created_at'&&row[2]==='2026-10-16T00:00:00.000Z'));
 assert.deepEqual(calls.at(-1),['limit',50]);
 assert.deepEqual(await loadTripNotifications({...store,local:true},trip),[]);
 assert.deepEqual(await loadTripNotifications({...store,user:null},trip),[]);
});
test('notification rows escape private text and keep their original section link',()=>{
 const body=tripNotificationsBody([{id:'one',trip_id:trip,category:'expenses',title:'Dinner <script>',body:'Paid & split',created_at:'2026-11-15T00:00:00Z'}]);
 assert.match(body,/Dinner &lt;script&gt;/);assert.match(body,/Paid &amp; split/);assert.match(body,new RegExp(`/beta/trips/${trip}\\?tab=expenses`));
 assert.doesNotMatch(body,/data-activity-bell|data-activity-centre|Mark all|<script>/);
 assert.match(tripNotificationsBody([]),/No recent updates for this trip/);
 assert.match(tripNotificationsBody([],{offline:true}),/Connect to see this trip/);
});
test('inviting uses the current code only and never prepares an image or a read-only sharing link',async()=>{
 const previous=globalThis.location;globalThis.location={origin:'https://elsewhere.web.app'};
 try{for(const enabled of [true,false]){
  let dialog;const snapshot={trip:{id:trip,name:'A trip',archived:false},invite:{enabled,code:'ABC123XY'}};
  await handleBetaAction({action:'invite',snapshot,store:{user:{id:'owner'}},dialogs:{present:async options=>{dialog=options;}}});
  assert.match(dialog.body,/https:\/\/elsewhere\.web\.app\/join\?code=ABC123XY/);assert.doesNotMatch(dialog.body,/image|ready to share|Preparing|\/s\//i);
  const copyTag=dialog.body.match(/<button[^>]*id="pocket-invite-copy"[^>]*>/)[0];assert.equal(copyTag.includes('disabled'),!enabled);
 }}finally{globalThis.location=previous;}
});

test('trip notification links open exact change details, separate from the trip destination',()=>{
 const id='44444444-4444-4444-8444-444444444444';
 const body=tripNotificationsBody([{id,trip_id:trip,category:'itinerary',event_type:'plan_updated',title:'Trip plan updated',body:'Three places changed'}]);
 assert(body.includes('/beta/notifications?notice='+id));
 assert(!body.includes('?tab=itinerary'));
});
