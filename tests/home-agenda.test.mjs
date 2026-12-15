import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {homeAgenda,homeAgendaHtml,homeAgendaLink,homeTripDocumentList,openHomeTripDocuments,prepareHomeAgendaFocus,queueHomeAgendaFocus} from '../beta/home-agenda.js';
import {patchHomeAgendaController,homeAgendaScript} from '../scripts/package-home-agenda-update.mjs';
const id='11111111-1111-4111-8111-111111111111',now=new Date('2026-11-24T08:30:00Z'); // 2 p.m. in Kolkata
function fixture(){
 const trip={id,name:'Coastal break',destinations:'Mumbai',theme:'classic',start_date:'2026-11-23',end_date:'2026-11-26',timezone:'Asia/Kolkata',maps_enabled:false};
 const times=['08:00','12:59','13:00','13:30','14:00','16:00','23:30',null];
 const places=times.map((_,i)=>({id:'p'+i,title:'Place '+i,category:'nature',lat:19.076,lng:72.8777,tags:['Hidden tag'],notes:'Hidden description'}));
 const entries=times.map((time,i)=>({id:'e'+i,place_id:'p'+i,date:'2026-11-24',time,position:i,notes:'Hidden visit note'}));
 return {trip,places,entries,days:[]};
}
test('2 p.m. Home starts exactly at 1 p.m., sorts chronologically, and keeps untimed stops last',()=>{
 const s=fixture(),before=structuredClone(s),agenda=homeAgenda(s,now);
 assert.deepEqual(agenda.rows.map(row=>row.entry.id),['e2','e3','e4','e5','e6','e7']);assert.equal(agenda.target,'e4');assert.equal(agenda.date,'2026-11-24');assert.equal(agenda.day,2);assert.equal(agenda.rows.at(-1).label,'Any time');assert.deepEqual(s,before);
 const later=homeAgenda(s,new Date('2026-11-24T10:00:00Z'));assert.deepEqual(later.rows.map(row=>row.entry.id),['e5','e6','e7']);assert.equal(later.target,'e5');
});
test('completed/deleted stops, removed places, other days, stays and transport do not enter the snapshot',()=>{
 const s=fixture();s.entries[2].visited=true;s.entries[3].deleted=true;s.places[4].deleted=true;s.entries[5].date='2026-11-25';s.places[6].category='stays';s.places[7].category='transport';
 assert.deepEqual(homeAgenda(s,now).rows,[]);assert.equal(homeAgenda(s,now).target,'e1');
});
test('archived and completed trips do not show a Home agenda',()=>{
 for(const update of [{archived:true},{end_date:'2026-11-23'}]){const s=fixture();Object.assign(s.trip,update);assert.equal(homeAgenda(s,now),null);assert.equal(homeAgendaHtml(s,{now}),'');}
});
test('midnight and offset travel use actual instants while the trip timezone chooses today',()=>{
 const s=fixture();s.entries=[{id:'midnight',place_id:'p1',date:'2026-11-24',time:'00:15'},{id:'future',place_id:'p2',date:'2026-11-24',time:'01:00'},{id:'yesterday',place_id:'p3',date:'2026-11-23',time:'23:45'},{id:'zone',place_id:'p4',date:'2026-11-23',time:'23:00',departure_timezone:'Asia/Dubai'}];
 const agenda=homeAgenda(s,new Date('2026-11-23T19:00:00Z'));assert.equal(agenda.date,'2026-11-24');assert.deepEqual(agenda.rows.map(row=>row.entry.id),['midnight','zone','future']);assert.equal(agenda.rows[1].label,'00:30');
});
test('repeat visits retain entry identities; invalid schedules cannot create misleading times',()=>{
 const s=fixture();s.entries.push({...s.entries[4],id:'again',time:'15:00'},{...s.entries[4],id:'invalid',time:'not-time'});
 const agenda=homeAgenda(s,now);assert(agenda.rows.some(row=>row.entry.id==='e4'));assert(agenda.rows.some(row=>row.entry.id==='again'));assert(!agenda.rows.some(row=>row.entry.id==='invalid'));
});
test('Home uses horizontal timing, compact notes, weather, and separate Docs and map controls',()=>{
 const s=fixture();s.places[4].title='<Temple & garden>';const html=homeAgendaHtml(s,{now,base:''});
 assert(html.includes('A look at your day'));assert(html.includes('data-action="home-trip-documents"'));assert(html.includes('data-weather-kind="visit"'));assert(html.includes('data-weather-trip='));assert(html.includes('data-weather-time="14:00"'));assert(html.includes('google.com/maps/search/'));assert(html.includes('query='));assert(html.includes('&lt;Temple &amp; garden&gt;'));assert(html.includes('focus=stop&amp;stop=e4'));
 assert(html.includes('<time class="home-stop-time">14:00</time>'));
 assert(html.includes('Hidden description · Hidden visit note'));
 for(const hidden of ['Hidden tag','data-action="edit-','check-in'])assert(!html.includes(hidden));
 assert(!homeAgendaHtml(s,{now,unavailable:true,base:''}).includes('data-home-entry='));
 assert(homeAgendaHtml({...s,entries:[],places:[]},{now,loading:true}).includes('Loading your day'));
 assert(homeAgendaHtml({...s,entries:[],places:[]},{now}).includes('Nothing else scheduled today'));
 assert.equal(homeAgendaLink(s.trip,null,''),'/trips/'+id+'?tab=itinerary&focus=now');
});
const state=()=>({tab:'itinerary',betaRoute:false,collapsed:new Set(['2026-11-24']),expandedDays:new Set()});
test('the first day of an upcoming trip shares the Home row, weather and exact-stop links',()=>{
 const s=fixture();s.trip.start_date='2026-11-25';s.entries[4].date=s.trip.start_date;s.entries[4].time='04:05';
 const html=homeAgendaHtml(s,{now,base:''});
 assert.equal(homeAgenda(s,now),null);
 assert(html.includes('Day 1'));assert(html.includes('data-weather-date="2026-11-25"'));assert(html.includes('focus=stop&amp;stop=e4'));
 assert(html.includes('<time class="home-stop-time">04:05</time>'));assert(!html.includes('focus=now'));
 assert.equal(homeAgendaHtml(s,{now:new Date('2026-11-21T08:30:00Z')}),'');
 const href='https://elsewhere.web.app/trips/'+id+'?tab=itinerary&focus=stop&stop=e4',st=state();
 assert.equal(prepareHomeAgendaFocus({...s,entries:[],_pocketPartial:true,_pocketDay:s.trip.start_date},st,{href,now}),null);
 const target=prepareHomeAgendaFocus(s,st,{href,now});
 assert.equal(target.entry,'e4');assert.equal(st.betaDay,s.trip.start_date);assert(st.expandedDays.has(s.trip.start_date));
});
test('trip documents use ascending travel dates and place undated files last without mutating the snapshot',()=>{
 const documents=[{id:'late',date:'2026-11-26',filename:'Later.pdf'},{id:'undated',filename:'No date.pdf'},{id:'early',date:'2026-11-23',filename:'<Early>.pdf',private:true}].map(doc=>({...doc,status:'ready'}));
 const snapshot={documents},before=structuredClone(snapshot),html=homeTripDocumentList(snapshot);
 assert(html.indexOf('&lt;Early&gt;.pdf')<html.indexOf('Later.pdf')&&html.indexOf('Later.pdf')<html.indexOf('No date.pdf'));
 assert(html.includes('No travel date'));assert(html.includes('Only you can see this document'));assert.deepEqual(snapshot,before);
 assert(!homeTripDocumentList({...snapshot,_offline:true}).includes('data-action="open-document"'));
});
test('Docs waits for the async dialog and populates it when the full trip arrives',async()=>{
 const trip=fixture().trip,content={isConnected:true,innerHTML:''};
 const form={querySelector:()=>content,closest:()=>({open:true})};
 const dialogs={present:async({body})=>{content.innerHTML=body;return form;}};
 await openHomeTripDocuments({dialogs,trip,snapshot:{_pocketPartial:true},load:async()=>{
  assert.match(content.innerHTML,/Loading trip documents/);
  return {documents:[{id:'ticket',filename:'Train ticket',status:'ready'}]};
 }});
 assert.match(content.innerHTML,/Train ticket/);
 content.isConnected=false;
 await openHomeTripDocuments({dialogs,trip,load:async()=>({documents:[{filename:'Closed dialog'}]})});
 assert.match(content.innerHTML,/Loading trip documents/);
});
test('opening Home trip selects the current date, expands it, and consumes only focus parameters',()=>{
 const s=fixture(),st=state(),target=prepareHomeAgendaFocus(s,st,{href:'https://elsewhere.web.app/trips/'+id+'?tab=itinerary&focus=now&other=keep',now});
 assert.equal(target.entry,'e4');assert.equal(target.clean,'/trips/'+id+'?tab=itinerary&other=keep');assert.equal(st.betaDay,'2026-11-24');assert(!st.collapsed.has(target.date));assert(st.expandedDays.has(target.date));
 const exact=prepareHomeAgendaFocus(s,state(),{href:'https://elsewhere.web.app/beta/trips/'+id+'?tab=itinerary&focus=stop&stop=e5',now});assert.equal(exact.entry,'e5');
 const forged=prepareHomeAgendaFocus(s,state(),{href:'https://elsewhere.web.app/trips/'+id+'?tab=itinerary&focus=stop&stop=foreign',now});assert.equal(forged.entry,'e4');
 for(const href of ['https://elsewhere.web.app/trips/'+id+'?tab=itinerary','https://elsewhere.web.app/trips/another?focus=now'])assert.equal(prepareHomeAgendaFocus(s,state(),{href,now}),null);
 assert.equal(prepareHomeAgendaFocus({...s,_pocketPartial:true,_pocketDay:'2026-11-23'},state(),{href:'https://elsewhere.web.app/trips/'+id+'?focus=now',now}),null);
});
test('focus waits for the opening transition, runs once, and cannot scroll a different screen',()=>{
 const s=fixture(),href='https://elsewhere.web.app/trips/'+id+'?tab=itinerary&focus=now',target=prepareHomeAgendaFocus(s,state(),{href,now});
 const frames=[],calls=[],watchers=[];let transition=true;
 const node={dataset:{entry:'e4'},scrollIntoView:options=>calls.push(['scroll',options]),setAttribute(){},focus:()=>calls.push(['focus'])};
 const day={dataset:{day:target.date},querySelectorAll:()=>[node]},main={querySelector:()=>({dataset:{betaTripId:id}}),querySelectorAll:()=>[day]};
 const root={ownerDocument:{documentElement:{hasAttribute:()=>transition}},querySelector:()=>main};
 const win={location:{href},requestAnimationFrame:fn=>(frames.push(fn),frames.length),cancelAnimationFrame(){},MutationObserver:class{constructor(fn){watchers.push(fn);}observe(){}disconnect(){}}};
 queueHomeAgendaFocus(root,target,{win,replace:url=>calls.push(['replace',url])});frames.shift()();assert.deepEqual(calls,[]);
 transition=false;watchers[0]();frames.shift()();assert.equal(calls.filter(([kind])=>kind==='scroll').length,1);assert.equal(calls.at(-1)[1],target.clean);
 watchers[0]();frames.shift()?.();assert.equal(calls.filter(([kind])=>kind==='scroll').length,1);
 queueHomeAgendaFocus(root,target,{win});win.location.href='https://elsewhere.web.app/';frames.shift()();assert.equal(calls.filter(([kind])=>kind==='scroll').length,1);
});
test('release adapter fails closed on unknown or already-patched controllers',()=>{
 assert.throws(()=>patchHomeAgendaController('function other(){}'),/baseline needs review/);assert.throws(()=>patchHomeAgendaController('__elsewhereHomeAgenda'),/already installed/);
});
test('exact deployed bundle receives only the Home rendering/focus hooks',{skip:!process.env.HOME_AGENDA_BASELINE},async()=>{
 const original=await readFile(process.env.HOME_AGENDA_BASELINE,'utf8'),{js,proof}=await homeAgendaScript(original);
 assert.equal(proof.guardedInsertions,3);assert.match(js,/A look at your day/);assert(js.includes('checklist_visibility'));assert(js.includes('air-quality-api.open-meteo.com'));assert(js.includes('serviceWorker.register("/sw.js")'));assert(!js.includes('Find your evening colours'));
});
