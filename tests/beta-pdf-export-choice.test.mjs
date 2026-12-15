import test from 'node:test';
import assert from 'node:assert/strict';
import {exportPocketTripPdf} from '../beta/itinerary-pdf.js';

const origin='https://elsewhere.test',slug='coast-AbCdEfGh12345678';
const sample=()=>({trip:{id:'trip',name:'Coast weekend',destinations:'A little coast',appearance_theme:'tropical',start_date:'2026-12-05',end_date:'2026-12-06',timezone:'Asia/Kolkata',maps_enabled:false,planning_brief:{summary:'PRIVATE-PLANNING'}},days:[],places:[{id:'p',title:'Temple',category:'attractions',notes:'Visit after sunset',lat:15,lng:74},{id:'h',title:'Coastal lodge',category:'stays',notes:'Hotel reception note',lat:15.1,lng:74.1}],entries:[{id:'e',place_id:'p',date:'2026-12-05',position:0,visited:true},{id:'stay',place_id:'h',date:'2026-12-05',position:1,time:'15:00',arrival_date:'2026-12-06',arrival_time:'10:00'}],transports:[{id:'bus',from_entry_id:'e',to_entry_id:'stay',mode:'bus',service:'Coastal express',departure_date:'2026-12-05',arrival_date:'2026-12-05',departure_time:'13:00',arrival_time:'14:30'}],documents:[{filename:'PRIVATE-DOCUMENT'}],expenses:[{title:'PRIVATE-EXPENSE'}],participants:[{display_name:'PRIVATE-PERSON'}],invite:{code:'PRIVATE-INVITE'}});
async function browser(fn){
 const before=new Map(['window','location','navigator'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)])),targets=[];
 const navigator={onLine:true};Object.defineProperty(globalThis,'navigator',{configurable:true,value:navigator});Object.defineProperty(globalThis,'location',{configurable:true,value:{origin}});
 Object.defineProperty(globalThis,'window',{configurable:true,value:{open(url,name){
  const target={url,name,closed:false,writes:[],listeners:{},document:{fonts:{ready:Promise.resolve()},images:[],open(){},write(html){target.writes.push(html);},close(){}},addEventListener(name,fn){this.listeners[name]=fn;},focus(){this.focused=true;},print(){this.printed=true;},close(){this.closed=true;}};
  targets.push(target);return target;
 }}});
 try{await fn({targets,navigator});}finally{for(const[name,descriptor]of before){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}}
}

test('local/demo/guest/offline/archived PDF export applies selected content without any sharing lookup or extra modal',()=>browser(async({targets,navigator})=>{
 for(const scenario of ['local','demo','guest','snapshot-offline','browser-offline','archived']){
  const snapshot=sample(),store={rpc(){throw Error('A sharing RPC must not run');}};
  if(scenario==='local'||scenario==='demo')store[scenario]=true;
  if(scenario==='guest')snapshot._guest=true;
  if(scenario==='snapshot-offline')snapshot._offline=true;
  if(scenario==='archived')snapshot.trip.archived=true;
  navigator.onLine=scenario!=='browser-offline';
  const before=JSON.stringify(snapshot);
  await exportPocketTripPdf(snapshot,{store,includeStays:false,includeTransport:false});
  const target=targets.at(-1),html=target.writes.at(-1);
  assert.equal(target.printed,true,scenario);assert.equal(target.closed,false);assert.equal(targets.length,targets.indexOf(target)+1);
  assert.match(html,/Temple/);assert.match(html,/Visit after sunset/);assert.doesNotMatch(html,/Coastal lodge|Hotel reception note|Coastal express|class="pocket-pdf-online"|PRIVATE-|reader-visited/);assert.equal(JSON.stringify(snapshot),before);
 }
 assert.equal(targets.length,6);
}));
test('connected PDF lookup reuses only an enabled link and waits for it before printing',()=>browser(async({targets})=>{
 let resolve;const calls=[],snapshot=sample(),before=JSON.stringify(snapshot),store={rpc:(name,args)=>{calls.push({name,args});return new Promise(ready=>{resolve=ready;});}};
 const pending=exportPocketTripPdf(snapshot,{store,includeStays:false,includeTransport:true});
 assert.equal(targets.length,1);assert.equal(targets[0].url,'about:blank');assert.equal(targets[0].printed,undefined);
 await new Promise(setImmediate);assert.deepEqual(calls,[{name:'itinerary_share',args:{p_trip:'trip'}}]);assert.equal(targets[0].printed,undefined);
 resolve({enabled:true,slug,token:'a'.repeat(64)});await pending;
 const html=targets[0].writes.at(-1);assert.match(html,new RegExp(`href="${origin}/s/${slug}"`));assert.match(html,/Open the latest read-only itinerary/);assert.match(html,/Coastal express/);assert.match(html,/Arrival stop/);assert.doesNotMatch(html,/Coastal lodge|Hotel reception note|PRIVATE-|reader-visited/);assert.equal(targets[0].printed,true);assert.equal(JSON.stringify(snapshot),before);
}));
test('disabled connected sharing exports selected places and stays without enabling or linking to the disabled itinerary',()=>browser(async({targets})=>{
 const calls=[];await exportPocketTripPdf(sample(),{store:{rpc:async(name,args)=>{calls.push({name,args});return{enabled:false,slug,token:'b'.repeat(64)};}},includeStays:true,includeTransport:false});
 assert.deepEqual(calls,[{name:'itinerary_share',args:{p_trip:'trip'}}]);
 const html=targets[0].writes.at(-1);assert.match(html,/Temple/);assert.match(html,/Coastal lodge/);assert.doesNotMatch(html,/Coastal express|class="pocket-pdf-online"|coast-AbCdEfGh12345678|PRIVATE-/);assert.equal(targets[0].printed,true);assert.equal(targets.length,1);
}));
test('a failed sharing permission check closes the preparatory window and does not print or expose provider errors',()=>browser(async({targets})=>{
 const denied=Object.assign(new Error('PRIVATE-PERMISSION-DETAIL'),{kind:'permission'}),calls=[];
 await assert.rejects(exportPocketTripPdf(sample(),{store:{rpc:async(name,args)=>{calls.push({name,args});throw denied;}},includeStays:false,includeTransport:false}),error=>error===denied);
 assert.deepEqual(calls,[{name:'itinerary_share',args:{p_trip:'trip'}}]);assert.equal(targets.length,1);assert.equal(targets[0].closed,true);assert.equal(targets[0].printed,undefined);assert.equal(targets[0].writes.length,1);assert.match(targets[0].writes[0],/Preparing your itinerary/);assert.doesNotMatch(targets[0].writes[0],/Temple|PRIVATE-/);
}));
test('default PDF content retains stays and transport without completed-place strike-through or private data',()=>browser(async({targets})=>{
 await exportPocketTripPdf(sample(),{store:{local:true}});
 const html=targets[0].writes.at(-1);assert.match(html,/Temple/);assert.match(html,/Coastal lodge/);assert.match(html,/Coastal express/);assert.doesNotMatch(html,/PRIVATE-|reader-visited|<del>|<s>/);assert.match(html,/text-decoration:none!important/);assert.equal(targets[0].printed,true);
}));
