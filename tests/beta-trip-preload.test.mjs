import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createPocketTripPreload, pocketInitialDay, pocketDayPreview, readPocketFirstDay} from '../beta/trip-preload.js';
import {betaPreloadSource} from '../beta/build-preload.mjs';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const turn=()=>new Promise(setImmediate);
const trip={id:'one',start_date:'2026-12-01',end_date:'2026-12-30',timezone:'Asia/Kolkata',total_minor:'4567'};
const plan=(id='one')=>({trip:{...trip,id},entries:[],places:[],days:[],expenses:[],participants:[]});
const browser=()=>Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});

test('initial day uses the trip timezone for an active trip and day one for a future trip',()=>{
 assert.equal(pocketInitialDay(trip,new Date('2026-11-30T18:45:00Z')),'2026-12-01');
 assert.equal(pocketInitialDay(trip,new Date('2026-12-09T18:45:00Z')),'2026-12-10');
 assert.equal(pocketInitialDay(trip,new Date('2026-11-15T00:00:00Z')),'2026-12-01');
});

test('day preview retains overnight endpoints while excluding private/financial payloads and foreign records',()=>{
 const entry=(id,date,category='attractions')=>({id,trip_id:'one',place_id:id+'-place',date,place:{id:id+'-place',trip_id:'one',title:id,category}});
 const hotel=entry('hotel','2026-11-30','stays');hotel.arrival_date='2026-12-02';
 const destination=entry('next','2026-12-02');
 const row={...trip,days:[{date:'2026-12-01'},{date:'2026-12-02'}],entries:[hotel,entry('visit','2026-12-01'),{...entry('foreign','2026-12-01'),trip_id:'another'}],transports:[{id:'train',trip_id:'one',from_entry:hotel,to_entry:destination}],invite:{code:'private'},expenses:[{amount:999}]};
 const before=JSON.stringify(row),preview=pocketDayPreview(row,trip,'2026-12-01');
 assert.deepEqual(preview.entries.map(x=>x.id),['hotel','visit','next']);assert.equal(preview.places.length,3);
 assert.equal(preview.days.length,1);assert.equal(preview.trip.total_minor,'4567');
 assert.equal(preview._pocketDay,'2026-12-01');assert.equal(preview._pocketPartial,true);
 assert.deepEqual(preview.invite,{code:'',enabled:false});assert.deepEqual(preview.expenses,[]);assert.equal(preview.trip.invite,undefined);assert.equal(preview._loading,true);
 assert.equal(preview.transports[0].from_entry,undefined);assert.equal(JSON.stringify(row),before);
 assert.equal(pocketDayPreview({...row,id:'another'},trip,'2026-12-01'),null);
});

test('the first-day read is one scoped RLS query with date-overlap filters and a deadline',async()=>{
 browser();const calls=[];const row={...trip,days:[],entries:[],transports:[]};
 const query={};for(const name of ['select','eq','lte','or','abortSignal'])query[name]=(...args)=>{calls.push([name,...args]);return query;};
 query.maybeSingle=async()=>({data:row,error:null});
 const store={client:{from:table=>{calls.push(['from',table]);return query;}}};
 const result=await readPocketFirstDay(store,trip,{now:new Date('2026-11-15')});
 assert.equal(result._pocketDay,'2026-12-01');assert.deepEqual(calls.filter(x=>x[0]==='from'),[['from','trips']]);
 assert(calls.some(x=>x[0]==='eq'&&x[1]==='id'&&x[2]==='one'));
 assert(calls.some(x=>x[0]==='or'&&x[1].includes('arrival_date.gte.2026-12-01')&&x[2].referencedTable==='entries'));
 assert(calls.some(x=>x[0]==='or'&&x[1].includes('departure_date.lt.2026-12-01')&&x[2].referencedTable==='transports'));
 const select=calls.find(x=>x[0]==='select')[1];assert.match(select,/from_entry:entries!transports_from_entry_id_trip_id_fkey/);
 assert.doesNotMatch(select,/documents|invite|expense_splits|profiles/);assert(calls.find(x=>x[0]==='abortSignal')[1] instanceof AbortSignal);
});

test('opening while Home warms reuses one full request and paints the first day before it finishes',async()=>{
 browser();const first=deferred(),all=deferred(),updates=[];let reads=0;
 const store={user:{id:'alice'},snapshot:async()=>{reads++;return all.promise;}};
 const loader=createPocketTripPreload({getStore:()=>store,readDay:()=>first.promise,onPreview:(id,value)=>updates.push([id,value]),priorityMs:10000});
 const warming=loader.warm(trip),opening=loader.load('one',{reuse:true});
 first.resolve({...plan(),_pocketPartial:true,_pocketDay:'2026-12-01'});await turn();
 assert.equal(reads,1);assert.equal(updates.length,1);assert.equal(loader.peek('one')._pocketPartial,true);
 all.resolve(plan());await Promise.all([warming,opening]);
 assert.equal(reads,1);assert.equal(loader.peek('one')._pocketPartial,undefined);
 const cached=loader.peek('one');cached.trip.name='changed externally';assert.equal(loader.peek('one').trip.name,undefined);
 await loader.warm(trip);assert.equal(reads,1);await loader.load('one',{reuse:true});assert.equal(reads,2,'cached opening is visible while access and roles revalidate');
});

test('a slow or failed day preview cannot delay the full fetch beyond its short priority window',async()=>{
 browser();const pending=deferred();let reads=0;
 const store={user:{id:'alice'},snapshot:async()=>{reads++;return plan();}};
 const loader=createPocketTripPreload({getStore:()=>store,readDay:()=>pending.promise,priorityMs:0});
 await loader.warm(trip);assert.equal(reads,1);
 pending.resolve({...plan(),_pocketPartial:true});await turn();assert.equal(loader.peek('one')._pocketPartial,undefined);
 const fallback=createPocketTripPreload({getStore:()=>store,readDay:()=>Promise.reject(new Error('preview unavailable'))});
 await fallback.warm(trip);assert.equal(reads,2);
});

test('explicit opening starts the full read immediately and still reuses it',async()=>{
 browser();const day=deferred(),all=deferred();let reads=0;
 const store={user:{id:'alice'},snapshot:()=>{reads++;return all.promise;}};
 const loader=createPocketTripPreload({getStore:()=>store,readDay:()=>day.promise,priorityMs:10000});
 const warm=loader.warm(trip,{opening:true}),open=loader.load(trip.id,{reuse:true});
 await turn();assert.equal(reads,1);
 all.resolve(plan());day.resolve(null);
 await Promise.all([warm,open]);assert.equal(reads,1);
});

test('fresh writes/refreshes bypass warm values and older requests cannot overwrite a newer result',async()=>{
 browser();let reads=0;const old=deferred();
 const store={user:{id:'alice'},snapshot:async()=>++reads===1?old.promise:{...plan(),generation:reads}};
 const loader=createPocketTripPreload({getStore:()=>store,readDay:async()=>null});
 const warming=loader.warm(trip);await turn();
 const current=await loader.load('one');assert.equal(current.generation,2);
 old.resolve({...plan(),generation:1});assert.equal((await warming).generation,2);assert.equal(loader.peek('one').generation,2);
});

test('overlapping normal refreshes both resolve to the newer authoritative plan without a false conflict',async()=>{
 browser();const a=deferred(),b=deferred();let count=0;
 const store={user:{id:'alice'},snapshot:()=>++count===1?a.promise:b.promise};
 const loader=createPocketTripPreload({getStore:()=>store});
 const first=loader.load('one'),second=loader.load('one');await turn();
 b.resolve({...plan(),generation:2});assert.equal((await second).generation,2);
 a.resolve({...plan(),generation:1});assert.equal((await first).generation,2);
});

test('mutation invalidation cancels a delayed day response and its not-yet-started full request',async()=>{
 browser();const day=deferred(),updates=[];let reads=0;
 const store={user:{id:'alice'},snapshot:async()=>{reads++;return plan();}};
 const loader=createPocketTripPreload({getStore:()=>store,readDay:()=>day.promise,priorityMs:10000,onPreview:(...args)=>updates.push(args)});
 const warming=loader.warm(trip),cancelled=assert.rejects(warming,error=>error.kind==='pocket-superseded');
 loader.invalidate('one');day.resolve({...plan(),_pocketPartial:true});await cancelled;
 assert.equal(loader.peek('one'),null);assert.equal(updates.length,0);assert.equal(reads,0);
 await loader.load('one');assert.equal(reads,1,'fresh post-mutation data can still load');
});

test('a failed authoritative fetch cannot be followed by a late preview resurrecting its data',async()=>{
 browser();const day=deferred();let updates=0;
 const store={user:{id:'alice'},snapshot:async()=>{throw Object.assign(new Error('Access changed'),{kind:'permission'});}};
 const loader=createPocketTripPreload({getStore:()=>store,readDay:()=>day.promise,priorityMs:0,onPreview:()=>updates++});
 await assert.rejects(loader.warm(trip),/Access changed/);
 day.resolve({...plan(),_pocketPartial:true});await turn();
 assert.equal(loader.peek('one'),null);assert.equal(updates,0);
});

test('account, local-plan and connectivity changes discard private warm snapshots',async()=>{
 browser();let store={user:{id:'alice'},snapshot:async()=>plan()};
 const loader=createPocketTripPreload({getStore:()=>store,readDay:async()=>null});
 await loader.warm(trip);assert(loader.peek('one'));
 store={...store,user:{id:'bob'}};assert.equal(loader.peek('one'),null);
 await loader.warm(trip);store.local=true;assert.equal(loader.peek('one'),null);
 store.local=false;await loader.warm(trip);navigator.onLine=false;assert.equal(loader.peek('one'),null);
});

test('connectivity changes supersede old opening responses without replacing the newer offline cache',async()=>{
 for(const outcome of ['resolve','reject']){
  browser();const old=deferred();let reads=0;
  const offline={...plan(),_offline:true};
  const store={user:{id:'alice'},snapshot:()=>++reads===1?old.promise:Promise.resolve(offline)};
  const loader=createPocketTripPreload({getStore:()=>store});
  const opening=loader.load('one',{reuse:true});
  const superseded=assert.rejects(opening,error=>error.kind==='pocket-superseded'&&!/account changed/.test(error.message));
  await turn();navigator.onLine=false;
  assert.equal((await loader.load('one'))._offline,true);
  if(outcome==='resolve')old.resolve({...plan(),generation:'obsolete online read'});
  else old.reject(new Error('The network disconnected.'));
  await superseded;
  assert.equal(loader.peek('one')._offline,true,`${outcome}: old completion cannot replace the usable offline screen`);
  assert.equal(reads,2);
 }
});

test('connectivity changes also cancel a delayed warm preview and its old full download',async()=>{
 browser();const day=deferred(),updates=[];let reads=0;
 const store={user:{id:'alice'},snapshot:async()=>{reads++;return {...plan(),_offline:true};}};
 const loader=createPocketTripPreload({getStore:()=>store,readDay:()=>day.promise,priorityMs:10000,onPreview:(...args)=>updates.push(args)});
 const warming=loader.warm(trip),superseded=assert.rejects(warming,error=>error.kind==='pocket-superseded');
 await turn();navigator.onLine=false;
 await loader.load('one');
 day.resolve({...plan(),_pocketPartial:true});await superseded;
 assert.equal(reads,1,'only the new offline request runs');assert.equal(updates.length,0);
 assert.equal(loader.peek('one')._offline,true);
});

test('pending owner and local-mode changes still isolate old responses after connectivity changes',async()=>{
 for(const changed of ['owner','local']){
  browser();const old=deferred();let store={user:{id:'alice'},snapshot:()=>old.promise};
  const loader=createPocketTripPreload({getStore:()=>store});
  const opening=loader.load('one');
  const isolated=assert.rejects(opening,error=>/account changed/.test(error.message)&&error.kind!=='pocket-superseded');
  await turn();navigator.onLine=false;
  store=changed==='owner'?{...store,user:{id:'bob'}}:{...store,local:true};
  assert.equal(loader.peek('one'),null);
  // Even returning to the original identity must not revive its old request.
  store={...store,user:{id:'alice'},local:false};assert.equal(loader.peek('one'),null);
  old.resolve(plan());await isolated;assert.equal(loader.peek('one'),null);
 }
});

test('expiry, explicit invalidation and delayed sign-out responses never revive an old cache',async()=>{
 browser();let clock=10000;const late=deferred();let store={user:{id:'alice'},snapshot:async()=>plan()};
 const loader=createPocketTripPreload({getStore:()=>store,now:()=>clock,readDay:async()=>null,ttl:50});
 await loader.warm(trip);clock+=51;assert.equal(loader.peek('one'),null);
 await loader.warm(trip);loader.clear();assert.equal(loader.peek('one'),null);
 store.snapshot=()=>late.promise;const pending=loader.warm(trip);const rejected=assert.rejects(pending,/account changed/);await turn();
 store.user=null;late.resolve(plan());await rejected;assert.equal(loader.peek('one'),null);
});

test('final totals arriving before the day response are retained without another download',async()=>{
 browser();const all=deferred(),day=deferred();const store={user:{id:'alice'},snapshot:()=>all.promise};
 const loader=createPocketTripPreload({getStore:()=>store,readDay:()=>day.promise,priorityMs:10000});
 const warming=loader.warm({...trip,total_minor:undefined,_totalsLoading:true});
 loader.updateMetadata({...trip,total_minor:'9876',_totalsLoading:false});
 day.resolve({...plan(),_pocketPartial:true});await turn();
 assert.equal(loader.peek('one').trip.total_minor,'9876');assert.equal(loader.peek('one').trip._totalsLoading,false);
 all.resolve(plan());await warming;
});

test('the beta adapter wires only opening reuse while keeping mutation/auth invalidation and fast-tab guards',async()=>{
 let source=await readFile(new URL('../public/js/app.js',import.meta.url),'utf8');
 // Reproduce only the established controller substitutions this adapter consumes.
 source=source.replace('async function route() {','async function route() {\n  const betaPreviousSnapshot=snapshot;')
 .replace('    app.prepend(loading);','    const betaWarmHome=false,betaWarmTrips=false; if(betaWarmHome||betaWarmTrips){render();}')
 .replace('  const { action, id } = source.dataset;','  const { action, id } = source.dataset;')
 .replace('  store = await createStore({ deferLocalSync: true });','  store = await createStore({ deferLocalSync: true });\n  function previewDay(key){state.betaDay=key;render();void handleBetaAction();}');
 const output=betaPreloadSource(source,'/beta/trip-preload.js');
 assert.match(output,/reuse:betaOpeningTrip===id/);assert.match(output,/betaTripPreload\.warm\(chosen/);
 assert.match(output,/preview:betaOpeningPreview/);
 const pickerBody=output.match(/function previewDay\(key\)\{([^\n]*)\}/)?.[1];assert(pickerBody);
 for(const snapshot of [null,{trip}]){
  const state={};let renders=0,jumps=0;
  const choose=new Function('key','state','snapshot','render','handleBetaAction',pickerBody);
  choose('2026-12-07',state,snapshot,()=>renders++,()=>jumps++);
  assert.equal(state.betaDay,'2026-12-07');
  assert.equal(renders,snapshot?0:1,'only a partial opening preview replaces its content');
  assert.equal(jumps,snapshot?1:0,'a loaded plan jumps without detaching its selector');
 }
 assert.match(output,/async function mutate[^]*?betaTripPreload\.invalidate\(currentTrip\(\)\)/);
 assert.match(output,/store\.onAuthChange = \(\) => \{\s*betaTripPreload\.clear\(\)/);
 assert.match(output,/page\(\) === "trip" && snapshot && state\.tab === "checklist"/);
});
