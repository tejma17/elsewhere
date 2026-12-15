import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {tripMemberLink,isMemberTripShareLink} from '../public/js/trip-links.js';

const id='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
const origin='https://elsewhere.web.app';
const source=await readFile(new URL('../public/js/app.js',import.meta.url),'utf8');

test('member links contain a canonical trip ID and marker without invitation or read-only credentials',()=>{
 const trip={id:id.toUpperCase(),name:'  Winter\n getaway  ',invite:{code:'SECRET12'},token:'private-read-token'};
 const before=JSON.stringify(trip),share=tripMemberLink(trip,origin+'/beta');
 assert.deepEqual(share,{title:'Winter getaway · elsewhere',message:'Open Winter getaway on elsewhere',link:`${origin}/trips/${id}?join=1`,text:`Open Winter getaway on elsewhere\n${origin}/trips/${id}?join=1`});
 assert.equal(JSON.stringify(trip),before);
 assert.doesNotMatch(JSON.stringify(share),/SECRET12|private-read-token|\/beta|\/s\/|code=/);
 assert.equal(new URL(share.link).search,'?join=1');
 assert.equal(tripMemberLink({id},origin).title,'our next adventure · elsewhere');
 for(const invalid of [null,{}, {id:'not-a-trip'},{id:'------------------------------------'},{id:id+'/people'},{id:'g'+id.slice(1)}])assert.throws(()=>tripMemberLink(invalid,origin),/saved trip/);
 for(const site of ['file:///tmp/index.html','javascript:alert(1)','https://person:password@elsewhere.web.app'])assert.throws(()=>tripMemberLink({id},site));
});

test('only explicitly marked canonical member routes request an invite code',()=>{
 for(const path of [`/trips/${id}`,`/trips/${id}/`,`/beta/trips/${id}`]){
  assert.equal(isMemberTripShareLink({pathname:path,search:'?join=1'},id),true);
  assert.equal(isMemberTripShareLink({pathname:path,search:'?tab=itinerary&join=1'},id),true);
  for(const search of ['', '?join=0','?join=true','?join=','?join=1&join=0','?join=1&join=1','?code=SECRET12'])assert.equal(isMemberTripShareLink({pathname:path,search},id),false,search);
  assert.equal(isMemberTripShareLink({pathname:path,search:'?join=1'},other),false);
 }
 for(const path of ['/trips',`/trips/${id}/people`,`/trips/${id}?join=1`,`/other/trips/${id}`,`/s/${id}`,`/trips/${'x'.repeat(36)}`,`//trips/${id}`])assert.equal(isMemberTripShareLink({pathname:path,search:'?join=1'},id),false,path);
 assert.equal(isMemberTripShareLink(),false);
});

// Run the real controller branch with only its browser/store dependencies
// stubbed. A permission failure must not grant access or join automatically.
const refreshSource=source.slice(source.indexOf('async function refresh('),source.indexOf('\nfunction redirectLegacyJoin()'));
const fixture=({search='?join=1',outcome='denied',stale=false}={})=>{
 const events=[],initial={trip:{id:'previous'}};
 let current=id;
 const store={user:{id:'member'},snapshot:async()=>{if(stale)current=other;if(outcome==='denied')throw {kind:'permission'};if(outcome==='network')throw {kind:'network'};return {trip:{id},entries:[]};}};
 const location={pathname:`/trips/${id}`,search};
 const create=new Function('deps',`const {store,currentTrip,navigate,toast,render,location,isMemberTripShareLink}=deps;const tourDemo=null;const page=()=>"trip";const state={};let featuredTrips=[],featuredOwner=null,snapshot=deps.initial,previewTrip={id:"preview"};${refreshSource};return {refresh,get snapshot(){return snapshot;},get previewTrip(){return previewTrip;}};`);
 const runtime=create({store,initial,location,isMemberTripShareLink,currentTrip:()=>current,navigate:async path=>events.push(['navigate',path]),toast:(...args)=>events.push(['toast',...args]),render:()=>events.push(['render'])});
 return {runtime,events,initial};
};

test('an authorised member opens the original workspace without any join prompt',async()=>{
 const previous=globalThis.navigator;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{onLine:true}});
 try{
  const {runtime,events}=fixture({outcome:'joined'});await runtime.refresh();
  assert.equal(runtime.snapshot.trip.id,id);assert.equal(runtime.previewTrip,null);assert.deepEqual(events,[['render']]);
 }finally{if(previous===undefined)delete globalThis.navigator;else Object.defineProperty(globalThis,'navigator',{configurable:true,value:previous});}
});

test('a marked membership denial uses the existing blank-code join flow without a revoked-access toast',async()=>{
 const {runtime,events}=fixture();await runtime.refresh();
 assert.equal(runtime.snapshot,null);assert.deepEqual(events,[['navigate','/trips?action=join']]);
});

test('ordinary membership loss keeps the existing recovery path and an obsolete denial cannot redirect another trip',async()=>{
 const normal=fixture({search:'?tab=itinerary'});await normal.runtime.refresh();
 assert.equal(normal.runtime.snapshot,null);assert.equal(normal.events[0][1],'/trips');assert.equal(normal.events[1][0],'toast');assert.equal(normal.events[1][2],true);
 const late=fixture({stale:true});await late.runtime.refresh();
 assert.equal(late.runtime.snapshot,late.initial);assert.deepEqual(late.events,[]);
 const network=fixture({outcome:'network'});await assert.rejects(network.runtime.refresh(),error=>error.kind==='network');assert.deepEqual(network.events,[]);
});

test('sign-in returns to the shared route and joining still uses the server-owned code flow',async()=>{
 assert.match(source,/sessionStorage\.setItem\(\s*"elsewhere-return",\s*location\.pathname \+ location\.search/);
 assert.match(source,/else await dialogs\.join\(code\)/);
 const dialogs=await readFile(new URL('../public/js/dialogs.js',import.meta.url),'utf8');
 assert.match(dialogs,/const result = await ctx\.store\.joinTrip\(value\)/);
 assert.match(dialogs,/`\/join\?code=\$\{encodeURIComponent\(value\)\}`/);
});
