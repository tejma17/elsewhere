import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initialisePocketDays} from '../beta/day-expansion.js';
import {handleBetaAction} from '../beta/actions.js';
import {itineraryDayView} from '../public/js/views.js';
import {itineraryDates} from '../public/js/domain.js';

const user={id:'owner'},dates=['2030-01-01','2030-01-02','2030-01-03'];
const fixture=(id='trip')=>({trip:{id,name:'A real plan',start_date:dates[0],end_date:dates[2],timezone:'UTC',theme:'winter',maps_enabled:false},entries:[],places:[],transports:[],documents:[],document_links:[],days:[],participants:[]});
const viewState=()=>({collapsed:new Set(),expandedDays:new Set(),now:new Date('2030-01-02T12:00:00Z')});
const isClosed=(snapshot,date,state)=>itineraryDayView(snapshot,date,0,state).match(/<section class="([^"]+)"/)[1].split(/\s+/).includes('collapsed');

test('Pocket opens past, current and future days while the public default remains unchanged',()=>{
 const snapshot=fixture(),state=viewState(),before=JSON.stringify(snapshot);
 assert.equal(isClosed(snapshot,dates[0],state),true,'unmodified public rendering still auto-closes past days');
 initialisePocketDays(snapshot,state,user);
 assert.deepEqual([...state.expandedDays],dates);assert.equal(state.collapsed.size,0);
 for(const date of dates)assert.equal(isClosed(snapshot,date,state),false,date);
 assert.equal(JSON.stringify(snapshot),before);
});

test('actual day/all-day actions keep manual choices through rerenders and tab changes',async()=>{
 const previous=globalThis.document,snapshot=fixture(),state=viewState();
 initialisePocketDays(snapshot,state,user);
 const nodes=dates.map(date=>{
  const classes=new Set(),attributes={},body={inert:false};
  const day={dataset:{day:date},classList:{contains:name=>classes.has(name),toggle:(name,on)=>on?classes.add(name):classes.delete(name)},querySelector:selector=>selector==='.day-body'?body:selector==='.day-toggle'?source:null};
  const source={closest:()=>day,setAttribute:(name,value)=>attributes[name]=value};
  return {day,source,body,attributes};
 });
 globalThis.document={querySelectorAll:selector=>selector.startsWith('.journal-day-list>.day')?nodes.map(node=>node.day):[]};
 const act=(action,source=nodes[0].source)=>handleBetaAction({action,source,snapshot,state,store:{user}});
 try{
  await act('collapse-day');assert.equal(nodes[0].body.inert,true);assert.equal(nodes[0].attributes['aria-expanded'],'false');
  for(const tab of ['expenses','places','itinerary'])initialisePocketDays(structuredClone(snapshot),{...state,tab},user);
  assert.equal(isClosed(snapshot,dates[0],state),true);assert.equal(state.expandedDays.has(dates[0]),false);
  await act('collapse-day');initialisePocketDays(snapshot,{...state},user);
  assert.equal(isClosed(snapshot,dates[0],state),false);
  await act('beta-toggle-days');initialisePocketDays(snapshot,{...state},user);
  assert.deepEqual([...state.collapsed],dates);assert.equal(state.expandedDays.size,0);
  await act('beta-toggle-days');initialisePocketDays(snapshot,{...state},user);
  assert.equal(state.collapsed.size,0);assert.deepEqual([...state.expandedDays],dates);
 }finally{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;}
});

test('trip/account changes reset defaults and newly added days open without undoing earlier choices',()=>{
 const snapshot=fixture(),state=viewState();initialisePocketDays(snapshot,state,user);
 state.collapsed.add(dates[0]);state.expandedDays.delete(dates[0]);
 initialisePocketDays(snapshot,state,{...user,name:'Updated profile'});assert.equal(state.collapsed.has(dates[0]),true);
 snapshot.trip.end_date='2030-01-04';initialisePocketDays(snapshot,state,user);
 assert.equal(state.expandedDays.has('2030-01-04'),true);assert.equal(state.collapsed.has(dates[0]),true);
 initialisePocketDays({...snapshot,trip:{...snapshot.trip,id:'another-trip'}},state,user);
 assert.equal(state.collapsed.size,0);assert.deepEqual([...state.expandedDays],itineraryDates(snapshot));
 state.collapsed.add(dates[0]);state.expandedDays.delete(dates[0]);
 initialisePocketDays(snapshot,state,{id:'another-account'});
 assert.equal(state.collapsed.size,0);assert.equal(state.expandedDays.has(dates[0]),true);
 // The production route resets these same Sets before reopening a trip.
 state.collapsed.clear();state.expandedDays.clear();initialisePocketDays(snapshot,state,{id:'another-account'});
 assert.deepEqual([...state.expandedDays],itineraryDates(snapshot));
});

test('only the protected view owns expansion defaults; the local Pocket already starts open',async()=>{
 const beta=await readFile(new URL('../beta/views.js',import.meta.url),'utf8'),publicApp=await readFile(new URL('../public/js/app.js',import.meta.url),'utf8');
 assert.match(beta,/initialisePocketDays\(s,state,user\)/);assert.doesNotMatch(beta,/if\(!initialised\.has/);
 assert.doesNotMatch(publicApp,/initialisePocketDays|day-expansion/);

});
