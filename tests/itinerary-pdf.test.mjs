import test from 'node:test';
import assert from 'node:assert/strict';
import {readerPage} from '../public/js/itinerary-reader.js';
import {exportItineraryPdf,exportTripPdf} from '../public/js/itinerary-pdf.js';
import {safeReadOnlyPath} from '../public/js/itinerary-links.js';
const origin='https://elsewhere.test',slug='hampi-AbCdEfGh12345678';
const snapshot={trip:{id:'trip',name:'Hampi',start_date:'2026-12-05',end_date:'2026-12-05',timezone:'Asia/Kolkata',destinations:'Hampi',maps_enabled:true,tags:[]},days:[],places:[{id:'p',title:'Temple',category:'attractions',lat:15,lng:76}],entries:[{id:'e',place_id:'p',date:'2026-12-05',position:0}],transports:[],documents:[{filename:'PRIVATE'}],expenses:[{title:'PRIVATE'}]};
function browser(){
  const handlers=new Set(),targets=[];
  globalThis.location={origin};
  globalThis.window={open(url){const target={url,closed:false,postMessage(data,to){this.data=data;this.to=to;},close(){this.closed=true;}};targets.push(target);return target;},addEventListener(type,fn){handlers.add(fn);},removeEventListener(type,fn){handlers.delete(fn);}};
  const ready=async()=>{await new Promise(setImmediate);const target=targets.at(-1),nonce=target.url.split('#print-')[1];for(const fn of[...handlers])await fn({origin,source:target,data:{type:'elsewhere-print-ready',nonce}});};
  return{targets,ready};
}
test('PDF omits maps, retains only itinerary data, and links only to the read-only route',async()=>{
  assert(readerPage(snapshot).includes('id="reader-map"'));
  const html=readerPage(snapshot,{print:true,readOnlyPath:`/s/${slug}`,origin});
  assert(!html.includes('id="reader-map"'));assert(!html.includes('reader-map-panel'));assert(!html.includes('id="request-join"'));
  assert(html.includes(`href="${origin}/s/${slug}"`));assert(html.includes('Open read-only itinerary'));
  for(const url of['https://evil.test/s/'+slug,'/trips/trip','/?join=CODE','/s/'+slug+'?token=secret','javascript:alert(1)'])assert.equal(safeReadOnlyPath(url,origin),'');
  const b=browser(),pending=exportItineraryPdf(snapshot,{share:{slug}});await b.ready();await pending;
  assert.equal(b.targets[0].data.readOnlyPath,`/s/${slug}`);assert(!JSON.stringify(b.targets[0].data).includes('PRIVATE'));
});
test('PDF keeps visited places readable without changing live progress',()=>{
  const visited={...snapshot,entries:snapshot.entries.map(entry=>({...entry,visited:true}))};
  assert(readerPage(visited).includes('reader-visited'));
  const pdf=readerPage(visited,{print:true});
  assert(!pdf.includes('reader-visited'));assert(!pdf.includes('<span>Visited</span>'));
  assert(pdf.includes('Temple'));assert.equal(visited.entries[0].visited,true);
});
test('PDF export respects disabled sharing until the user chooses enable and export',async()=>{
  const b=browser(),calls=[];let options;
  const store={rpc:async(name,args)=>{calls.push(args);return{token:'a'.repeat(64),slug,enabled:args.p_enabled===true};}};
  await exportTripPdf({snapshot,store,dialogs:{present:opts=>{options=opts;}}});
  assert.equal(calls.length,1);assert(!calls[0].p_enabled);assert(b.targets[0].closed);assert(options.label.includes('Enable link'));
  const pending=options.submit();await b.ready();await pending;
  assert.equal(calls.at(-1).p_enabled,true);assert.equal(b.targets.at(-1).data.readOnlyPath,`/s/${slug}`);
});
test('guest PDF export never requests account access or enables an online share link',async()=>{
  const b=browser();
  const pending=exportTripPdf({snapshot:{...snapshot,_guest:true},store:{local:true,rpc(){throw new Error('Guest export reached the server');}},dialogs:{present(){throw new Error('Guest export required sign-in');}}});
  await b.ready();await pending;
  assert.equal(b.targets.at(-1).data.readOnlyPath,'');
  assert(b.targets.at(-1).data.snapshot.entries.length);
  assert(!JSON.stringify(b.targets.at(-1).data).includes('PRIVATE'));
});
