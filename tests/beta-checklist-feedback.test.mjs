import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {createChecklistFeedback} from '../beta/checklist-feedback.js';
import {betaChecklistFeedbackSource} from '../beta/build-checklist.mjs';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const tick=()=>new Promise(setImmediate);
const copy=value=>structuredClone(value);
function fixture({online=true,local=false,root=null}={}){
 let snapshot={trip:{id:'trip',content_version:0},checklist:[{id:'a',title:'Book train',completed:false,version:3,priority:'normal'},{id:'b',title:'Pack',completed:true,version:1,priority:'normal'}]},tripId='trip',depth=0;
 const writes=[],reads=[],accepted=[],syncErrors=[],writeQueue=[],readQueue=[];
 const store={user:{id:'owner'},authUser:{id:'owner'},local,
  saveChecklist(trip,data,old){writes.push({trip,data:copy(data),old:copy(old),depth});const task=deferred();writeQueue.push(task);return task.promise;},
  snapshot(trip,options){reads.push({trip,options,depth});const task=deferred();readQueue.push(task);return task.promise;}
 };
 const feedback=createChecklistFeedback({getContext:()=>({store,snapshot,tripId}),getRoot:()=>root,online:()=>online,accept:next=>{snapshot=next;accepted.push(next);feedback.reconcile();},run:async work=>{depth++;try{return await work();}finally{depth--; }},onRefreshError:error=>syncErrors.push(error)});
 return {feedback,store,writes,reads,accepted,syncErrors,writeQueue,readQueue,get snapshot(){return snapshot;},set snapshot(next){snapshot=next;},get tripId(){return tripId;},set tripId(next){tripId=next;},get depth(){return depth;}};
}

test('Home and global routes safely reconcile and paint without an active trip snapshot',()=>{
 // A route can still contain the outgoing checklist DOM while the controller
 // has already cleared its selected trip. Do not paint that stale view.
 const root={addEventListener(){},querySelector(){return {querySelectorAll(){throw Error('Global routes must not paint a checklist.');}};}};
 for(const tripId of [null,undefined,''])for(const snapshot of [null,undefined,{}, {trip:null}]){
  const f=fixture({root});f.tripId=tripId;f.snapshot=snapshot;
  assert.doesNotThrow(()=>f.feedback.reconcile());assert.doesNotThrow(()=>f.feedback.paint());
  assert.equal(f.snapshot,snapshot);assert.throws(()=>f.feedback.toggle('a'),/Reopen the trip/);
  assert.equal(f.writes.length,0);assert.equal(f.reads.length,0);
 }
 // Loading a selected trip also starts without a full snapshot.
 const loading=fixture({root});loading.snapshot=null;
 assert.doesNotThrow(()=>loading.feedback.paint());assert.throws(()=>loading.feedback.toggle('a'),/Reopen the trip/);
});

test('leaving for Home while saving rolls back pending feedback and ignores the old account response',async()=>{
 const f=fixture(),old=f.snapshot,pending=f.feedback.toggle('a');
 f.tripId=undefined;f.snapshot=null;f.feedback.reconcile();f.feedback.paint();
 assert.equal(old.checklist[0].completed,false);
 f.store.user=null;f.store.authUser=null;assert.doesNotThrow(()=>f.feedback.paint());
 f.writeQueue[0].reject(new Error('Previous trip request failed.'));assert.equal(await pending,false);
 assert.equal(f.snapshot,null);assert.equal(f.accepted.length,0);assert.equal(f.reads.length,0);assert.equal(f.syncErrors.length,0);
});

test('a delayed completion is visible synchronously, writes its original version once and blocks conflicting row edits/reorders',async()=>{
 const f=fixture(),pending=f.feedback.toggle('a');
 assert.equal(f.snapshot.checklist[0].completed,true);
 assert.equal(f.writes.length,1);assert.equal(f.writes[0].old.completed,false);assert.equal(f.writes[0].old.version,3);assert.equal(f.writes[0].data.completed,true);
 assert.equal(f.writes[0].depth,1);assert.equal(f.feedback.blocks('edit-checklist','a'),true);assert.equal(f.feedback.blocks('edit-checklist','b'),false);assert.equal(f.feedback.blocks('move-checklist','b'),true);
 assert.equal(await f.feedback.toggle('a'),false);assert.equal(f.writes.length,1);
 f.writeQueue[0].resolve('a');await tick();assert.equal(f.snapshot.checklist[0].version,4);assert.equal(f.reads.length,1);assert.equal(f.reads[0].depth,1);
 const next=copy(f.snapshot);next.trip.content_version=1;next.checklist[0].reminder_revision='server-revision';f.readQueue[0].resolve(next);await pending;
 assert.equal(f.accepted.length,1);assert.equal(f.snapshot.checklist[0].reminder_revision,'server-revision');assert.equal(f.feedback.blocks('edit-checklist','a'),false);assert.equal(f.feedback.blocks('move-checklist','b'),false);assert.equal(f.depth,0);
});

test('a rejected write rolls back only completion, leaves notes/version intact and permits retry',async()=>{
 const f=fixture(),pending=f.feedback.toggle('b'),rejection=assert.rejects(pending,/changed/);
 assert.equal(f.snapshot.checklist[1].completed,false);
 f.snapshot.checklist[1].notes='An unrelated draft';f.writeQueue[0].reject(new Error('This item changed.'));await rejection;
 assert.equal(f.snapshot.checklist[1].completed,true);assert.equal(f.snapshot.checklist[1].version,1);assert.equal(f.snapshot.checklist[1].notes,'An unrelated draft');assert.equal(f.reads.length,0);assert.equal(f.depth,0);
 const retry=f.feedback.toggle('b'),retryFailure=assert.rejects(retry,/retry/);assert.equal(f.writes.length,2);f.writeQueue[1].reject(new Error('retry'));await retryFailure;
});

test('pending feedback survives a fresh render snapshot and rolls that copy back on write failure',async()=>{
 const f=fixture(),original=f.snapshot,pending=f.feedback.toggle('a'),rejection=assert.rejects(pending,/failed/);
 f.snapshot={...copy(f.snapshot),checklist:copy(original.checklist).map(row=>({...row,completed:row.id==='b'}))};
 f.feedback.reconcile();assert.equal(f.snapshot.checklist[0].completed,true);
 f.writeQueue[0].reject(new Error('Save failed.'));await rejection;
 assert.equal(original.checklist[0].completed,false);assert.equal(f.snapshot.checklist[0].completed,false);
});

test('a newer authoritative edit is never overwritten by optimistic reconciliation or rollback',async()=>{
 const f=fixture(),pending=f.feedback.toggle('a'),rejection=assert.rejects(pending,/conflict/);
 f.snapshot={...copy(f.snapshot),checklist:[{...f.snapshot.checklist[0],completed:false,version:5,title:'Changed by a traveller'},f.snapshot.checklist[1]]};
 f.feedback.reconcile();assert.equal(f.snapshot.checklist[0].completed,false);
 f.writeQueue[0].reject(new Error('conflict'));await rejection;
 assert.equal(f.snapshot.checklist[0].completed,false);assert.equal(f.snapshot.checklist[0].version,5);assert.equal(f.snapshot.checklist[0].title,'Changed by a traveller');
});

test('independent completion writes keep their own rollback and preserve a newer snapshot when reads finish out of order',async()=>{
 const f=fixture(),a=f.feedback.toggle('a'),b=f.feedback.toggle('b');
 assert.deepEqual(f.snapshot.checklist.map(row=>row.completed),[true,false]);assert.equal(f.depth,2);
 f.writeQueue[0].resolve('a');await tick();f.writeQueue[1].resolve('b');await tick();assert.equal(f.reads.length,2);
 const old={trip:{id:'trip',content_version:1},checklist:[{id:'a',title:'Book train',completed:true,version:4},{id:'b',title:'Pack',completed:true,version:1}]};
 const newer=copy(f.snapshot);newer.trip.content_version=2;f.readQueue[1].resolve(newer);await b;
 f.readQueue[0].resolve(old);await a;
 assert.equal(f.accepted.length,1);assert.equal(f.snapshot.trip.content_version,2);assert.deepEqual(f.snapshot.checklist.map(row=>row.completed),[true,false]);assert.equal(f.depth,0);
});

test('a second pending item remains optimistic when another successful write refreshes the trip',async()=>{
 const f=fixture(),a=f.feedback.toggle('a'),b=f.feedback.toggle('b'),bFailure=assert.rejects(b,/denied/);
 f.writeQueue[0].resolve('a');await tick();
 f.readQueue[0].resolve({trip:{id:'trip',content_version:1},checklist:[{id:'a',title:'Book train',completed:true,version:4},{id:'b',title:'Pack',completed:true,version:1}]});await a;
 assert.equal(f.snapshot.checklist[1].completed,false);
 f.writeQueue[1].reject(new Error('denied'));await bFailure;assert.deepEqual(f.snapshot.checklist.map(row=>row.completed),[true,true]);
});

test('a successful write is kept if refreshing fails, with the acknowledged version ready for another edit',async()=>{
 const f=fixture(),pending=f.feedback.toggle('a');
 f.writeQueue[0].resolve('a');await tick();f.readQueue[0].reject(new Error('Network unavailable'));await pending;
 assert.equal(f.snapshot.checklist[0].completed,true);assert.equal(f.snapshot.checklist[0].version,4);assert.equal(f.syncErrors.length,1);assert.equal(f.depth,0);
 const retry=f.feedback.toggle('a'),failure=assert.rejects(retry,/retry/);assert.equal(f.writes[1].old.version,4);assert.equal(f.writes[1].data.completed,false);f.writeQueue[1].reject(new Error('retry'));await failure;
});

test('a late pre-click background snapshot cannot undo confirmed completion, including after a later failed toggle',async()=>{
 const f=fixture(),stale=copy(f.snapshot),pending=f.feedback.toggle('a');
 f.writeQueue[0].resolve('a');await tick();const authoritative=copy(f.snapshot);authoritative.checklist[0].reminder_revision='server-revision';authoritative.trip.content_version=1;f.readQueue[0].resolve(authoritative);await pending;
 f.snapshot=copy(stale);f.feedback.reconcile();assert.equal(f.snapshot.checklist[0].completed,true);assert.equal(f.snapshot.checklist[0].version,4);assert.equal(f.snapshot.checklist[0].reminder_revision,'server-revision');
 const retry=f.feedback.toggle('a'),failure=assert.rejects(retry,/denied/);f.feedback.reconcile();assert.equal(f.snapshot.checklist[0].completed,false);f.writeQueue[1].reject(new Error('denied'));await failure;
 f.snapshot=copy(stale);f.feedback.reconcile();assert.equal(f.snapshot.checklist[0].completed,true);assert.equal(f.snapshot.checklist[0].version,4);
 // A genuinely newer edit wins and becomes the version fence for late reads.
 f.snapshot.checklist[0]={...f.snapshot.checklist[0],completed:false,version:7};f.feedback.reconcile();f.snapshot=copy(stale);f.feedback.reconcile();assert.equal(f.snapshot.checklist[0].completed,false);assert.equal(f.snapshot.checklist[0].version,7);
});

test('sign-out or account replacement while saving cannot refresh, roll back or notify the new account',async()=>{
 for(const change of [store=>{store.user=null;store.authUser=null;},store=>{store.user={id:'other'};store.authUser={id:'other'};}]){
  const f=fixture(),pending=f.feedback.toggle('a'),old=f.snapshot;
  change(f.store);f.snapshot={trip:{id:'trip'},checklist:[{id:'a',title:'Another account item',completed:true,version:8}]};f.feedback.reconcile();
  assert.equal(old.checklist[0].completed,false);f.writeQueue[0].reject(new Error('Old account request failed.'));assert.equal(await pending,false);
  assert.equal(f.reads.length,0);assert.equal(f.accepted.length,0);assert.equal(f.syncErrors.length,0);assert.equal(f.snapshot.checklist[0].version,8);
 }
});

test('leaving and returning to a trip invalidates the old operation even if its IDs match again',async()=>{
 const f=fixture(),pending=f.feedback.toggle('a');
 f.tripId='other-trip';f.feedback.reconcile();f.tripId='trip';f.snapshot=copy(f.snapshot);f.feedback.reconcile();
 f.writeQueue[0].resolve('a');await pending;
 assert.equal(f.reads.length,0);assert.equal(f.accepted.length,0);assert.equal(f.snapshot.checklist[0].completed,false);
});

test('an account change during the post-save read cannot accept its response or display a stale error',async()=>{
 const f=fixture(),pending=f.feedback.toggle('a');f.writeQueue[0].resolve('a');await tick();
 f.store.user={id:'other'};f.store.authUser={id:'other'};f.snapshot={trip:{id:'trip'},checklist:[]};f.feedback.reconcile();
 f.readQueue[0].resolve({trip:{id:'trip',content_version:1},checklist:[{id:'a',completed:true,version:4}]});await pending;
 assert.equal(f.accepted.length,0);assert.deepEqual(f.snapshot.checklist,[]);assert.equal(f.syncErrors.length,0);assert.equal(f.depth,0);
});

test('offline remote writes and unavailable rows fail before changing anything; local plans keep offline completion',async()=>{
 const remote=fixture({online:false});assert.throws(()=>remote.feedback.toggle('a'),/offline/);assert.equal(remote.writes.length,0);assert.equal(remote.snapshot.checklist[0].completed,false);
 const missing=fixture();assert.throws(()=>missing.feedback.toggle('gone'),/no longer available/);assert.equal(missing.writes.length,0);
 const local=fixture({online:false,local:true}),pending=local.feedback.toggle('a');assert.equal(local.snapshot.checklist[0].completed,true);local.writeQueue[0].resolve('a');await tick();local.readQueue[0].resolve(copy(local.snapshot));await pending;assert.equal(local.snapshot.checklist[0].completed,true);
});

test('the real app source uses optimistic completion inside its existing error/permission flow and preserves other mutations',async()=>{
 const original=await readFile(new URL('../public/js/app.js',import.meta.url),'utf8'),adapted=betaChecklistFeedbackSource(original,'/beta/checklist-feedback.js');
 await transform(adapted,{loader:'js',target:'es2022',format:'esm'});
 assert(original.includes('if (action === "toggle-checklist") await mutate('));assert(!adapted.includes('if (action === "toggle-checklist") await mutate('));
 const toggle=adapted.indexOf('if (action === "toggle-checklist") await betaChecklistFeedback.toggle(id);');
 assert(toggle>adapted.indexOf('if (snapshot && ADMIN_ACTIONS.has(action)) requireTripAdmin(snapshot,store.user);'));
 assert.match(adapted,/run:async work=>\{mutationDepth\+\+;try\{return await work\(\);\}finally\{mutationDepth--;/);
 assert.match(adapted,/function render\(\) \{\n  betaChecklistFeedback\.reconcile\(\);/);assert.match(adapted,/async function route\(\) \{\n  betaChecklistFeedback\.reconcile\(\);/);
 assert.match(adapted,/mountCollectionTools\(app\);\n  betaChecklistFeedback\.paint\(\);/);
 assert(adapted.includes('move: (id,before) => mutate(() => store.reorderChecklist'));
 const start=adapted.indexOf('    if (["add-checklist","edit-checklist"'),end=adapted.indexOf('    if (action === "edit-day")',start),handler=adapted.slice(start,end),AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 const click=new AsyncFunction('action','id','snapshot','betaChecklistFeedback','dialogs','source','store','mutate','orderedChecklist','setChecklistNotifications','app',handler);
 const f=fixture(),pending=click('toggle-checklist','a',f.snapshot,f.feedback,{},null,f.store,()=>{throw Error('The delayed public mutate path must not be called.');});
 assert.equal(f.snapshot.checklist[0].completed,true);assert.equal(f.writes.length,1);
 await click('edit-checklist','a',f.snapshot,f.feedback,{checklist(){throw Error('An edit cannot race completion.');}});
 f.writeQueue[0].resolve('a');await tick();f.readQueue[0].resolve(copy(f.snapshot));await pending;
 const packager=await readFile(new URL('../scripts/package-journey-beta.mjs',import.meta.url),'utf8');assert.match(packager,/return betaHomeAgendaSource\(betaChecklistFeedbackSource\(betaNavigationSource\(betaPreloadSource\(source/);
});
