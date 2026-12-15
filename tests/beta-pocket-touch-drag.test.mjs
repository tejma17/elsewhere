import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {installPocketTouchDrag} from '../beta/pocket-touch-drag.js';

// Event-level guard tests, deliberately without a browser/layout substitute.
// The real gesture, hit-testing and FLIP are checked with browser QA.
function fixture(){
 const handlers=new Map(),windowHandlers=new Map(),timers=new Map();let timerId=0,created=0,writes=0,removed=0,modal=false;
 let snapshot={trip:{id:'trip',start_date:'2026-12-01',end_date:'2026-12-03',timezone:'UTC'},places:[{id:'place',category:'nature'}],entries:[{id:'entry',place_id:'place',date:'2026-12-01',position:1,version:4}],days:[]};
 const store={},context={store,owner:'owner',account:'owner'};
 const row={isConnected:true,dataset:{entry:'entry'}},handle={disabled:false,closest:()=>row},target={closest:()=>handle};
 const win={navigator:{onLine:true},setTimeout:fn=>{const id=++timerId;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),addEventListener:(name,fn)=>windowHandlers.set(name,fn),removeEventListener:name=>windowHandlers.delete(name)};
 const doc={defaultView:win,body:{append(){},classList:{remove(){}}},documentElement:{hasAttribute:()=>true},createElement(){created++;return {setAttribute(){},remove(){removed++;}};},querySelector:()=>modal?{}:null,querySelectorAll:()=>[],addEventListener:(name,fn)=>handlers.set(name,fn),removeEventListener:name=>handlers.delete(name)};
 const dispose=installPocketTouchDrag({getSnapshot:()=>snapshot,getContext:()=>({...context}),openDay(){},onMove(){writes++;},onError(){},document:doc});
 const event=overrides=>({target,button:0,pointerType:'touch',pointerId:9,isPrimary:true,clientX:10,clientY:10,...overrides});
 return {handlers,windowHandlers,timers,context,row,handle,win,dispose,event,get snapshot(){return snapshot;},set snapshot(next){snapshot=next;},set modal(value){modal=value;},get created(){return created;},get writes(){return writes;},get removed(){return removed;},down(overrides){handlers.get('pointerdown')(event(overrides));},runHold(){const [id,fn]=timers.entries().next().value||[];assert(fn,'A hold should be pending');timers.delete(id);fn();}};
}

test('mouse and nonprimary gestures leave desktop drag and normal taps untouched',()=>{
 const f=fixture();
 for(const overrides of [{pointerType:'mouse'},{pointerType:'touch',isPrimary:false},{pointerType:'pen',button:1}])f.down(overrides);
 assert.equal(f.timers.size,0);assert.equal(f.created,1);assert.equal(f.writes,0);f.dispose();
});

test('a short icon tap does not suppress its Visit click or issue a move',()=>{
 const f=fixture();f.down();assert.equal(f.timers.size,1);f.handlers.get('pointerup')(f.event());
 assert.equal(f.timers.size,0);
 f.handlers.get('click')(f.event({preventDefault(){assert.fail('Short taps remain normal clicks');},stopImmediatePropagation(){assert.fail('Short taps remain normal clicks');}}));
 assert.equal(f.created,1);assert.equal(f.writes,0);f.dispose();
});

test('scrolling before the hold and pointer cancellation cancel the pending gesture',()=>{
 const f=fixture();f.down();f.handlers.get('pointermove')(f.event({clientY:23}));assert.equal(f.timers.size,0);
 f.down();f.handlers.get('pointercancel')(f.event());assert.equal(f.timers.size,0);
 f.down({pointerType:'pen'});f.windowHandlers.get('scroll')();assert.equal(f.timers.size,0);
 assert.equal(f.writes,0);f.dispose();
});

test('account replacement, sign-out and store replacement during the hold cannot activate a drag',()=>{
 for(const change of [f=>{f.context.account='other';f.context.owner='other';},f=>{f.context.account='';f.context.owner='';},f=>{f.context.store={};}]){
  const f=fixture();f.down();change(f);f.runHold();assert.equal(f.created,1);assert.equal(f.writes,0);assert.equal(f.timers.size,0);f.dispose();
 }
});

test('a fresh snapshot with matching trip and entry IDs invalidates the captured hold',()=>{
 const f=fixture();f.down();f.snapshot=structuredClone(f.snapshot);f.runHold();assert.equal(f.created,1);assert.equal(f.writes,0);f.dispose();
});

test('detached source markup and becoming offline during a hold cannot activate',()=>{
 for(const change of [f=>{f.row.isConnected=false;},f=>{f.win.navigator.onLine=false;}]){
  const f=fixture();f.down();change(f);f.runHold();assert.equal(f.created,1);assert.equal(f.writes,0);f.dispose();
 }
});

test('hotel and transport records, offline snapshots and open dialogs cannot become place drags',()=>{
 for(const change of [f=>{f.snapshot.places[0].category='stays';},f=>{f.snapshot.places[0].category='transport';},f=>{f.snapshot._offline=true;},f=>{f.modal=true;}]){
  const f=fixture();change(f);f.down();assert.equal(f.timers.size,0);assert.equal(f.writes,0);f.dispose();
 }
});

test('navigation and cleanup remove a pending hold and all installed listeners',()=>{
 for(const name of ['popstate','hashchange','blur','resize']){
  const f=fixture();f.down();f.windowHandlers.get(name)();assert.equal(f.timers.size,0);f.dispose();assert.equal(f.handlers.size,0);assert.equal(f.windowHandlers.size,0);assert.equal(f.removed,1);
 }
 const f=fixture();f.down();f.dispose();assert.equal(f.timers.size,0);assert.equal(f.handlers.size,0);assert.equal(f.windowHandlers.size,0);
});

test('the touch stylesheet parses and the protected packager includes it after Pocket itinerary',async()=>{
 const css=await readFile(new URL('../beta/pocket-touch-drag.css',import.meta.url),'utf8');
 const result=await transform(css,{loader:'css',minify:true,target:'es2022'});assert.equal(result.warnings.length,0);
 const packager=await readFile(new URL('../scripts/package-journey-beta.mjs',import.meta.url),'utf8');
 assert(packager.includes("'pocket-itinerary.css','pocket-touch-drag.css'"));
 assert(packager.includes("replace('installItineraryDrag({','installBetaItineraryDrag({')"));
 assert(packager.includes('installItineraryDrag(options);'));assert(packager.includes('installPocketTouchDrag({...options,getContext:'));
});
