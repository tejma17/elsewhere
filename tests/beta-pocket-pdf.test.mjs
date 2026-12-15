import test from 'node:test';
import assert from 'node:assert/strict';
import {pocketPdfSnapshot,pocketPdfDocument,pocketPdfMapModel,pocketPdfOverview,resolvePocketPdfMapTiles,exportPocketItineraryPdf} from '../beta/itinerary-pdf.js';
import {openItinerarySharing} from '../public/js/itinerary-sharing.js';
import {collapsePocketTransport} from '../beta/runtime.js';
import {pocketPdfThemeValues,pocketPdfThemeCss,resolvePocketPdfSvg} from '../beta/pocket-pdf-theme.js';
const origin='https://elsewhere.test',slug='winter-AbCdEfGh12345678';
const sample=()=>({trip:{id:'trip',name:'Winter break',destinations:'Himalaya',destination_profile:{theme:'winter'},start_date:'2026-12-05',end_date:'2026-12-06',timezone:'Asia/Kolkata',maps_enabled:true,tags:[],banner:{kind:'upload',document_id:'PRIVATE-BANNER'},planning_brief:{summary:'Planning summary in full',assumptions:['Allow a slow morning'],decisions:[{label:'Choose a trail',detail:'Full decision details',status:'decision_needed',source_ids:['guide']}],sources:[{id:'guide',title:'Local guide',url:'https://example.org/guide',checked_on:'2026-11-15'}]}},days:[{date:'2026-12-05',timezone:'Asia/Kolkata',notes:'Full day notes\nSecond planning line'}],places:[{id:'p',title:'Temple',category:'attractions',lat:32,lng:76,notes:'Full place note'},{id:'h',title:'Mountain lodge',category:'stays',lat:32.1,lng:76.2,notes:'Full hotel note'},{id:'idea',title:'Maybe a lake',category:'nature',lat:null,lng:null}],entries:[{id:'e',place_id:'p',date:'2026-12-05',position:0,visited:true,notes:'Full visit note'},{id:'stay',place_id:'h',date:'2026-12-05',time:'15:00',arrival_date:'2026-12-06',arrival_time:'10:00',position:1,notes:'Check in at reception'},{id:'idea-entry',place_id:'idea',date:null,position:2}],transports:[{id:'bus',from_entry_id:'e',to_entry_id:'stay',mode:'bus',service:'Mountain bus',departure_date:'2026-12-05',arrival_date:'2026-12-05',departure_time:'13:00',arrival_time:'14:30',notes:'Full journey note'}],documents:[{filename:'PRIVATE-FILE'}],expenses:[{title:'PRIVATE-EXPENSE'}],participants:[{display_name:'PRIVATE-PERSON'}],invite:{code:'PRIVATE-CODE'}});

test('Pocket PDF expands itinerary notes, omits planning research, preserves theme and places overview immediately before ground',()=>{
 const snapshot=sample(),before=JSON.stringify(snapshot),html=pocketPdfDocument(snapshot,{origin,readOnlyPath:`/s/${slug}`});
 for(const text of ['Full place note','Full hotel note','Full visit note','Full day notes','Second planning line','Full journey note'])assert.ok(html.includes(text),text);
 assert.doesNotMatch(html,/trip-research|Planning summary in full|Full decision details|Allow a slow morning|Local guide|example\.org\/guide/);assert.match(html,/data-pocket-scene="winter"/);assert.match(html,new RegExp(`href="${origin}/s/${slug}"`));
 assert.doesNotMatch(html,/PRIVATE-|reader-visited|<span>Visited<\/span>|data-action=|data-document-preview/);assert.equal(JSON.stringify(snapshot),before);
 assert.ok(html.indexOf('class="pocket-pdf-overview"')>html.indexOf('class="pocket-pdf-days"'));
 assert.ok(html.indexOf('class="pocket-pdf-overview"')<html.indexOf('class="beta-theme-ground pocket-theme-ground"'));
 assert.match(html,/Locations not added:<\/strong> Maybe a lake/);
 const bad=sample();bad.trip.planning_brief.extra_private='PRIVATE-BRIEF';assert.equal(pocketPdfSnapshot(bad).trip.planning_brief,undefined);
 assert.doesNotMatch(pocketPdfDocument(snapshot,{origin,readOnlyPath:'https://evil.test/s/'+slug}),/href="https:\/\/evil/);
});
test('PDF stay and transport choices default on and filter both itinerary and map without changing normal places or the snapshot',()=>{
 const snapshot=sample(),before=JSON.stringify(snapshot);
 snapshot.places.push({id:'station',title:'Hill railway station',category:'transport',lat:32.04,lng:76.08,notes:'Station note'});snapshot.entries.push({id:'station-entry',place_id:'station',date:'2026-12-05',position:2});
 const original=JSON.stringify(snapshot),defaults=pocketPdfDocument(snapshot,{origin});
 assert.match(defaults,/Mountain lodge/);assert.match(defaults,/Mountain bus/);assert.match(defaults,/Hill railway station/);
 for(const includeStays of [true,false])for(const includeTransport of [true,false]){
  const options={includeStays,includeTransport},plan=pocketPdfSnapshot(snapshot,options),html=pocketPdfDocument(snapshot,{origin,...options}),map=pocketPdfMapModel(snapshot,options);
  assert.ok(plan.places.some(place=>place.id==='p'));assert.match(html,/Temple/);assert.ok(map.places.some(place=>place.id==='p'));
  assert.equal(plan.places.some(place=>place.id==='h'),includeStays);assert.equal(map.places.some(place=>place.id==='h'),includeStays);assert.equal(html.includes('Mountain lodge'),includeStays);
  assert.equal(plan.transports.length>0,includeTransport);assert.equal(html.includes('Mountain bus'),includeTransport);
  assert.equal(plan.places.some(place=>place.id==='station'),includeTransport);assert.equal(map.places.some(place=>place.id==='station'),includeTransport);assert.equal(html.includes('Hill railway station'),includeTransport);
  if(!includeStays&&includeTransport){assert.match(html,/Arrival stop/);assert.match(html,/Full journey note/);assert.doesNotMatch(html,/Full hotel note|Check in at reception/);}
  assert.equal(JSON.stringify(snapshot),original);
 }
 assert.notEqual(original,before); // The fixture, never the exporter, added the station.
});
test('print layout uses readable type, dotted visit connections, inline theme art and photo above details with absolute public asset URLs',()=>{
 const themes=['classic','tropical','alpine','urban','woodland','desert','countryside','heritage','winter'],accents=new Set();
 for(const theme of themes){
  const snapshot=sample();snapshot.trip.destination_profile.theme=theme;const html=pocketPdfDocument(snapshot,{origin});
  assert.match(html,new RegExp(`data-trip-theme="${theme}"`));assert.match(html,/class="pocket-pdf-chapter-art"/);assert.match(html,/data-pocket-scene=/);
  assert.match(html,/<div class="pocket-pdf-page-scenery" aria-hidden="true">/);assert.match(html,/class="pocket-pdf-page-scene pocket-pdf-page-scene-top"/);assert.match(html,/class="pocket-pdf-page-scene pocket-pdf-page-scene-bottom"/);
  assert.match(html,/pocket-pdf-page-scenery\{position:fixed;inset:0;z-index:0;overflow:visible;pointer-events:none\}/);assert.match(html,/opacity:\.065/);assert.match(html,/bottom:0;width:100%;height:29mm/);
  assert.match(html,/font:11pt\/1\.5 Sora/);assert.match(html,/font-size:11pt/);assert.match(html,/border-left:2px dotted var\(--line\)/);
  assert.match(html,/class="reader-ticket-stub"/);assert.match(html,/class="reader-journey"/);assert.match(html,/reader-journey\{[^}]*margin:9px 0 11px 22px/);
  assert.match(html,/src="https:\/\/elsewhere\.test\/beta-assets\/assets\/[a-z-]+\.jpg"/);assert.match(html,/src:url\('https:\/\/elsewhere\.test\/assets\/fonts\/sora-variable\.ttf'\)/);
  assert.doesNotMatch(html,/<img[^>]*src="\/|reader-cover-shade|planningBrief|trip-research|break-before:page/);
  assert.ok(html.indexOf('<div class="pocket-pdf-cover-photo">')<html.indexOf('<div class="reader-cover-copy">'));
  accents.add(html.match(/--accent:([^;}]*)/)[1]);
 }
 assert.equal(accents.size,themes.length);
 const snapshot=sample();snapshot.trip.banner={kind:'commons',url:'https://upload.wikimedia.org/wikipedia/commons/a/ab/Trip.jpg',source:'https://commons.wikimedia.org/wiki/File:Trip.jpg',artist:'Photo author',license:'CC BY-SA'};
 const html=pocketPdfDocument(snapshot,{origin});assert.match(html,/src="https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/a\/ab\/Trip\.jpg"/);assert.match(html,/Photo author · CC BY-SA/);assert.match(html,/data-pdf-cover-fallback="https:\/\/elsewhere.test\/beta-assets\/assets\/himalayan-morning.jpg"/);
 snapshot.trip.banner.url='https://private.example/file.jpg';assert.doesNotMatch(pocketPdfDocument(snapshot,{origin}),/private\.example|Photo author/);
});
test('long expanded notes retain normal block fragmentation instead of a clipped or unbreakable grid row',()=>{
 const snapshot=sample(),note=Array.from({length:1600},(_,index)=>`Detail ${index}.`).join(' ');snapshot.places[0].notes=note;
 const before=JSON.stringify(snapshot),html=pocketPdfDocument(snapshot,{origin});assert.ok(html.includes(note));assert.equal(JSON.stringify(snapshot),before);
 assert.match(html,/reader-stop\{[^}]*display:block;[^}]*break-inside:auto;overflow:visible\}/);
 assert.match(html,/reader-note\{[^}]*orphans:2;widows:2;break-inside:auto;overflow:visible\}/);
 assert.match(html,/reader-stop h3\{break-after:avoid/);assert.match(html,/reader-stay\{[^}]*break-inside:auto;overflow:visible/);assert.match(html,/reader-journey\{[^}]*break-inside:auto;overflow:visible/);
 assert.doesNotMatch(html,/reader-stop\{[^}]*display:grid|reader-stop\{[^}]*max-height|reader-note\{[^}]*overflow:hidden/);
});
test('portable PDF markup resolves SVG colors from the same tokens and retains normal-flow map dimensions and first-fragment metadata',()=>{
 const snapshot=sample();snapshot.entries[0].time='11:00';snapshot.places[0].tags=['Slow travel'];snapshot.places[0].notes='A long note. '.repeat(900);
 const html=pocketPdfDocument(snapshot,{origin}),palette=pocketPdfThemeValues('winter');
 assert.doesNotMatch(html,/\b(?:fill|stroke|color)="(?:var\(|currentColor)/);assert.match(html,new RegExp(`fill="${palette['scene-back']}"`));assert.match(html,new RegExp(`stroke="${palette['place-temple']}"`));
 assert.equal(resolvePocketPdfSvg('<svg fill="var(--scene-front)" stroke="currentColor"><path fill="none"/></svg>','winter',{color:palette['place-nature']}),`<svg fill="${palette['scene-front']}" stroke="${palette['place-nature']}"><path fill="none"/></svg>`);assert.ok(pocketPdfThemeCss('winter').includes(`--scene-front:${palette['scene-front']}`));
 assert.match(html,/<svg viewBox="0 0 760 420" width="760" height="420" aria-hidden="true">/);assert.match(html,/pocket-pdf-map>svg\{position:relative;z-index:1;display:block;width:100%;height:auto\}/);assert.doesNotMatch(html,/pocket-pdf-map\{[^}]*aspect-ratio/);
 const stop=html.slice(html.indexOf('<article class="reader-stop"'),html.indexOf('</article>',html.indexOf('<article class="reader-stop"')));assert.ok(stop.indexOf('class="reader-stop-meta"')<stop.indexOf('class="reader-stop-copy"'));assert.ok(stop.indexOf('<time>11:00</time>')<stop.indexOf('A long note.'));
 assert.match(html,/reader-stop-copy>\.reader-note:last-of-type\{break-after:avoid\}/);assert.match(html,/reader-place-tags\{break-before:avoid;break-inside:avoid;/);assert.match(html,/pocket-pdf-brand>a\{[^}]*white-space:nowrap;flex-shrink:0/);
});
test('PDF place and stay titles link to Google Maps searches even without saved coordinates or embedded maps',()=>{
 const snapshot=sample();snapshot.trip.maps_enabled=false;const html=pocketPdfDocument(snapshot,{origin});
 assert.match(html,/<h3><a class="reader-place-link" href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Temple"[^>]*>Temple<\/a><\/h3>/);
 assert.match(html,/<h3><a class="reader-place-link" href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Mountain\+lodge"[^>]*>Mountain lodge<\/a><\/h3>/);
 assert.match(html,/<h3><a class="reader-place-link" href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=Maybe\+a\+lake"[^>]*>Maybe a lake<\/a><\/h3>/);
 assert.doesNotMatch(html,/google\.com\/maps\/dir|dir_action|class="pocket-pdf-map-tile"/);assert.match(html,/Maps are switched off/);
 assert.doesNotMatch(pocketPdfDocument(snapshot,{origin,includeStays:false}),/Mountain lodge/);
});
test('overview bounds every saved pin with at most twelve existing-provider tiles, including dateline and missing coordinates',()=>{
 for(const points of [[[32,76],[32.1,76.2]],[[20,179.7],[20,-179.7]],[[0,-180],[0,180]],[[-80,-120],[80,120]]]){
  const snapshot=sample();snapshot.places[0].lat=points[0][0];snapshot.places[0].lng=points[0][1];snapshot.places[1].lat=points[1][0];snapshot.places[1].lng=points[1][1];
  const model=pocketPdfMapModel(snapshot);assert.equal(model.pins.length,2);assert.equal(model.missing.length,1);assert.ok(model.tiles.length<=12);assert.ok(model.tiles.length>0);
  for(const pin of model.pins){assert.ok(pin.x>=25&&pin.x<=model.width-25);assert.ok(pin.y>=25&&pin.y<=model.height-25);}
  assert.ok(model.tiles.every(tile=>/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/.test(tile.url)));
 }
 const off=sample();off.trip.maps_enabled=false;assert.doesNotMatch(pocketPdfOverview(off),/class="pocket-pdf-map-tile"/);assert.match(pocketPdfOverview(off),/Maps are switched off/);assert.doesNotMatch(pocketPdfOverview(sample(),{offline:true}),/class="pocket-pdf-map-tile"/);
});
test('nearby places retain local zoom and a singleton is centred without a rounding-induced world wrap',()=>{
 const snapshot=sample();snapshot.places=Array.from({length:15},(_,index)=>({id:`near-${index}`,title:`Nearby ${index}`,category:'nature',lat:32.5+index%5*.013,lng:75.9+index*.008}));snapshot.entries=snapshot.places.map((place,index)=>({id:`entry-${index}`,place_id:place.id,date:'2026-12-05',position:index}));
 const model=pocketPdfMapModel(snapshot),xs=model.pins.map(pin=>pin.x),ys=model.pins.map(pin=>pin.y);
 assert.equal(model.pins.length,15);assert.ok(model.zoom>=10,`local zoom was ${model.zoom}`);assert.ok(Math.max(...xs)-Math.min(...xs)>200);assert.ok(Math.max(...ys)-Math.min(...ys)>100);assert.equal(new Set(model.pins.map(pin=>`${pin.x},${pin.y}`)).size,15);
 assert.ok(xs.every(x=>x>=40&&x<=model.width-40));assert.ok(ys.every(y=>y>=40&&y<=model.height-40));
 snapshot.entries=snapshot.entries.slice(0,1);const single=pocketPdfMapModel(snapshot);assert.equal(single.zoom,10);assert.equal(single.pins[0].x,single.width/2);assert.equal(single.pins[0].y,single.height/2);
});
test('30 dense or identical locations retain true coordinates with deterministic distinct callouts and visible leader lines',()=>{
 for(const identical of [false,true]){
  const snapshot=sample();snapshot.places=Array.from({length:30},(_,index)=>({id:`dense-${index}`,title:`Place ${index+1}`,category:'nature',lat:32+(identical?0:index%5*.000001),lng:76+(identical?0:Math.floor(index/5)*.000001)}));snapshot.entries=snapshot.places.map((place,index)=>({id:`entry-${index}`,place_id:place.id,date:'2026-12-05',position:index}));
  const original=JSON.stringify(snapshot),model=pocketPdfMapModel(snapshot),again=pocketPdfMapModel(snapshot);assert.equal(model.width,760);assert.equal(model.height,420);assert.equal(model.zoom,12);assert.equal(model.pins.length,30);assert.ok(model.tiles.length<=12);assert.deepEqual(model,again);assert.equal(JSON.stringify(snapshot),original);
  assert.equal(new Set(model.pins.map(pin=>`${pin.labelX},${pin.labelY}`)).size,30);
  for(let index=0;index<model.pins.length;index++){
   const pin=model.pins[index];assert.equal(pin.number,index+1);assert.ok(pin.x>=48&&pin.x<=model.width-48);assert.ok(pin.y>=48&&pin.y<=model.height-48);assert.ok(pin.labelX>=19&&pin.labelX<=model.width-19);assert.ok(pin.labelY>=19&&pin.labelY<=model.height-19);assert.equal(pin.callout,true);
   for(const other of model.pins.slice(index+1))assert.ok(Math.hypot(pin.labelX-other.labelX,pin.labelY-other.labelY)>=32-1e-7);
   if(identical){assert.equal(pin.x,model.width/2);assert.equal(pin.y,model.height/2);}
  }
  const html=pocketPdfOverview(snapshot,{mapTiles:{sources:new Map(),failed:1}});assert.equal((html.match(/class="pocket-pdf-map-leader"/g)||[]).length,30);assert.equal((html.match(/class="pocket-pdf-map-anchor"/g)||[]).length,0);assert.match(html,/their locations/);
  for(let number=1;number<=30;number++)assert.ok(html.includes(`dominant-baseline="central">${number}</text>`));
 }
});
test('many spread locations across the dateline and globe keep all anchors and labels inside a bounded viewport',()=>{
 for(const worldwide of [false,true]){
  const snapshot=sample();snapshot.places=Array.from({length:60},(_,index)=>({id:`spread-${index}`,title:`Place ${index+1}`,category:'attractions',lat:worldwide?-80+index/59*160:-12+index%10*.04,lng:worldwide?-179+index/59*358:index%2?179.8+index*.0002:-179.8-index*.0002}));snapshot.entries=snapshot.places.map((place,index)=>({id:`entry-${index}`,place_id:place.id,date:'2026-12-05',position:index}));
  const model=pocketPdfMapModel(snapshot);assert.equal(model.pins.length,60);assert.ok(model.tiles.length<=12);assert.ok(model.zoom<=16);
  for(let index=0;index<model.pins.length;index++){
   const pin=model.pins[index];assert.ok(pin.x>=48&&pin.x<=model.width-48);assert.ok(pin.y>=48&&pin.y<=model.height-48);assert.ok(pin.labelX>=19&&pin.labelX<=model.width-19);assert.ok(pin.labelY>=19&&pin.labelY<=model.height-19);
   for(const other of model.pins.slice(index+1))assert.ok(Math.hypot(pin.labelX-other.labelX,pin.labelY-other.labelY)>=32-1e-7);
  }
  if(!worldwide)assert.ok(model.zoom>=8,'Dateline neighbours should not become a world map.');
 }
});
test('large plans use additional readable map panels while fetching one bounded tile viewport',async()=>{
 const snapshot=sample();snapshot.places=Array.from({length:180},(_,index)=>({id:`large-${index}`,title:`Place ${index+1}`,category:'nature',lat:32,lng:76}));snapshot.entries=snapshot.places.map((place,index)=>({id:`entry-${index}`,place_id:place.id,date:'2026-12-05',position:index}));
 const model=pocketPdfMapModel(snapshot);assert.equal(model.pins.length,180);assert.equal(new Set(model.pins.map(pin=>pin.panel)).size,2);assert.ok(model.tiles.length<=12);
 for(const panel of [0,1]){
  const pins=model.pins.filter(pin=>pin.panel===panel);assert.ok(pins.length<=96);
  for(let index=0;index<pins.length;index++){const pin=pins[index];assert.equal(pin.x,380);assert.equal(pin.y,210);assert.ok(pin.labelX>=19&&pin.labelX<=741);assert.ok(pin.labelY>=19&&pin.labelY<=401);for(const other of pins.slice(index+1))assert.ok(Math.hypot(pin.labelX-other.labelX,pin.labelY-other.labelY)>=32-1e-7);}
 }
 let requested=0;const tiles=await resolvePocketPdfMapTiles(snapshot,{fetchTile:async()=>{requested++;return new Response('Tile unavailable',{status:403});}});assert.equal(requested,new Set(model.tiles.map(tile=>tile.url)).size);assert.ok(requested<=12);
 const html=pocketPdfOverview(snapshot,{mapTiles:tiles});assert.equal((html.match(/class="pocket-pdf-map" role="img"/g)||[]).length,2);assert.match(html,/Map 1 of 2 · Locations 1 - 96/);assert.match(html,/Map 2 of 2 · Locations 97 - 180/);for(let number=1;number<=180;number++)assert.ok(html.includes(`dominant-baseline="central">${number}</text>`));tiles.release();
});
test('print viewport tiles use the app request context and cache, reject HTTP/error responses, and release object URLs',async()=>{
 const created=[],revoked=[],requests=[],previous={create:URL.createObjectURL,revoke:URL.revokeObjectURL};
 URL.createObjectURL=blob=>{assert.equal(blob.type,'image/png');const source=`blob:tile-${created.length}`;created.push(source);return source;};URL.revokeObjectURL=source=>revoked.push(source);
 try{
  const snapshot=sample(),tiles=await resolvePocketPdfMapTiles(snapshot,{fetchTile:async(url,options)=>{requests.push({url,options});return requests.length===1?new Response('Access blocked',{status:403,headers:{'content-type':'image/png'}}):requests.length===2?new Response('<html>Error</html>',{headers:{'content-type':'text/html'}}):new Response('tile pixels',{headers:{'content-type':'image/png'}});}});
  assert.ok(requests.length>2&&requests.length<=12);assert.equal(new Set(requests.map(request=>request.url)).size,requests.length);assert.equal(tiles.failed,2);assert.equal(tiles.sources.size,requests.length-2);
  for(const{options}of requests){assert.equal(options.referrerPolicy,'strict-origin');assert.equal(options.cache,'default');assert.equal(options.credentials,'omit');assert.equal(options.headers,undefined);assert.equal(options.referrer,undefined);}
  const html=pocketPdfOverview(snapshot,{mapTiles:tiles});assert.doesNotMatch(html,/src="https:\/\/tile\.openstreetmap/);assert.match(html,/src="blob:tile-/);assert.match(html,/data-pdf-map-status>Some map tiles could not load/);assert.match(html,/Temple/);assert.doesNotMatch(html,/Access blocked|<html>Error/);
  tiles.release();tiles.release();assert.deepEqual(revoked,created);
  const disabled=sample();disabled.trip.maps_enabled=false;let fetched=false;const none=await resolvePocketPdfMapTiles(disabled,{fetchTile:async()=>{fetched=true;}});assert.equal(fetched,false);assert.equal(none.sources.size,0);none.release();
 }finally{URL.createObjectURL=previous.create;URL.revokeObjectURL=previous.revoke;}
});
test('unavailable or timed-out map tiles retain pins and an explicit map failure message',async()=>{
 let aborted;const snapshot=sample(),tiles=await resolvePocketPdfMapTiles(snapshot,{timeout:5,fetchTile:(_url,{signal})=>aborted??=new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true}))});
 assert.equal(tiles.sources.size,0);assert.ok(tiles.failed>0);const html=pocketPdfOverview(snapshot,{mapTiles:tiles});assert.doesNotMatch(html,/class="pocket-pdf-map-tile"/);assert.match(html,/data-pdf-map-status>Some map tiles could not load/);assert.match(html,/<g transform="translate/);tiles.release();
});
test('beta preview is printed only after share resolution and a rejected lookup closes the empty window',async()=>{
 const previous=new Map(['window','location','fetch'].map(name=>[name,globalThis[name]])),targets=[];let tileRequests=0;
 globalThis.fetch=async()=>{tileRequests++;return new Response('Access blocked',{status:403,headers:{'content-type':'image/png'}});};
 globalThis.location={origin};globalThis.window={open(){const target={closed:false,writes:[],document:{fonts:{ready:Promise.resolve()},images:[],open(){},write(html){target.writes.push(html);},close(){}},focus(){},print(){this.printed=true;},close(){this.closed=true;}};targets.push(target);return target;}};
 try{
  let release;const pending=exportPocketItineraryPdf(sample(),{resolveShare:()=>new Promise(resolve=>{release=resolve;})});await new Promise(setImmediate);assert.equal(targets[0].printed,undefined);assert.equal(tileRequests,0);release({slug});await pending;assert.equal(targets[0].printed,true);assert.doesNotMatch(targets[0].writes.at(-1),/PRIVATE-|src="https:\/\/tile\.openstreetmap/);assert.match(targets[0].writes.at(-1),/data-pdf-map-status>Some map tiles could not load/);
  await assert.rejects(exportPocketItineraryPdf(sample(),{resolveShare:()=>{throw new Error('Share disabled');}}),/Share disabled/);assert.equal(targets[1].closed,true);assert.equal(targets[1].printed,undefined);
 }finally{for(const[name,value]of previous){if(value===undefined)delete globalThis[name];else globalThis[name]=value;}}
});
test('export waits for checked viewport tiles and cleans their object URLs after printing or a closed preview',async()=>{
 const previous=new Map(['window','location','fetch'].map(name=>[name,globalThis[name]])),originalURL={create:URL.createObjectURL,revoke:URL.revokeObjectURL},targets=[],requests=[],created=[],revoked=[];
 globalThis.location={origin};globalThis.fetch=(_url,options)=>new Promise(resolve=>requests.push({resolve,options}));
 URL.createObjectURL=()=>{const source=`blob:export-${created.length}`;created.push(source);return source;};URL.revokeObjectURL=source=>revoked.push(source);
 globalThis.window={open(){const target={closed:false,writes:[],listeners:{},addEventListener(name,handler){this.listeners[name]=handler;},document:{fonts:{ready:Promise.resolve()},images:[],open(){},write(html){target.writes.push(html);},close(){}},focus(){},print(){this.printed=true;},close(){this.closed=true;}};targets.push(target);return target;}};
 const finishRequests=async()=>{for(let i=0;i<10;i++){for(const request of requests.splice(0))request.resolve(new Response('tile pixels',{headers:{'content-type':'image/png'}}));await new Promise(setImmediate);}};
 try{
  const pending=exportPocketItineraryPdf(sample(),{share:{slug}});await new Promise(setImmediate);assert.ok(requests.length>0);assert.equal(targets[0].printed,undefined);assert.equal(created.length,0);await finishRequests();await pending;assert.equal(targets[0].printed,true);assert.match(targets[0].writes.at(-1),/src="blob:export-/);assert.doesNotMatch(targets[0].writes.at(-1),/src="https:\/\/tile\.openstreetmap/);assert.equal(revoked.length,0);
  targets[0].listeners.afterprint();targets[0].listeners.pagehide();assert.deepEqual(revoked,created);
  const closing=exportPocketItineraryPdf(sample(),{share:{slug}});await new Promise(setImmediate);targets[1].closed=true;const rejected=assert.rejects(closing,/PDF preview was closed/);await finishRequests();await rejected;assert.equal(targets[1].printed,undefined);assert.deepEqual(revoked,created);
 }finally{URL.createObjectURL=originalURL.create;URL.revokeObjectURL=originalURL.revoke;for(const[name,value]of previous){if(value===undefined)delete globalThis[name];else globalThis[name]=value;}}
});
test('export forwards chosen content and waits for a failed cover to load its theme fallback before printing',async()=>{
 const previous=new Map(['window','location'].map(name=>[name,globalThis[name]])),snapshot=sample(),targets=[];snapshot.trip.maps_enabled=false;
 let finishFallback,decodes=0,hidden=0;const fallback=`${origin}/beta-assets/assets/himalayan-morning.jpg`;
 const cover={src:'https://upload.wikimedia.org/unavailable.jpg',hasAttribute:name=>name==='data-pdf-cover',getAttribute:()=>fallback,closest:()=>({setAttribute(){hidden++;}}),decode(){decodes++;return decodes===1?Promise.reject(new Error('Cover unavailable')):new Promise(resolve=>{finishFallback=resolve;});}};
 globalThis.location={origin};globalThis.window={open(){const target={closed:false,writes:[],document:{fonts:{ready:Promise.resolve()},images:[cover],open(){},write(html){target.writes.push(html);},close(){}},focus(){},print(){this.printed=true;},close(){this.closed=true;}};targets.push(target);return target;}};
 try{
  const pending=exportPocketItineraryPdf(snapshot,{share:{slug},includeStays:false,includeTransport:true});await new Promise(setImmediate);
  assert.equal(targets[0].printed,undefined);assert.equal(decodes,2);assert.equal(cover.src,fallback);assert.equal(hidden,0);
  const html=targets[0].writes.at(-1);assert.match(html,/Mountain bus/);assert.match(html,/Arrival stop/);assert.doesNotMatch(html,/Mountain lodge|Full hotel note|Planning summary in full/);
  finishFallback();await pending;assert.equal(targets[0].printed,true);
  cover.decode=()=>Promise.reject(new Error('No network'));cover.src='https://upload.wikimedia.org/unavailable.jpg';
  await exportPocketItineraryPdf(snapshot,{includeStays:false,includeTransport:false});assert.equal(hidden,1);assert.equal(targets[1].printed,true);assert.doesNotMatch(targets[1].writes.at(-1),/Mountain bus|Mountain lodge/);
 }finally{for(const[name,value]of previous){if(value===undefined)delete globalThis[name];else globalThis[name]=value;}}
});
test('preview-less sharing keeps one link box and preserves the normal public Preview by default',async()=>{
 const previous=globalThis.location;globalThis.location={origin};
 try{for(const allowPreview of [true,false]){
  let rendered='';const input={addEventListener(){}};const host={set innerHTML(value){rendered=value;},querySelector:selector=>selector==='input'?input:null};
  const form={closest:()=>({classList:{add(){}}}),querySelector:selector=>selector==='#itinerary-share-controls'?host:selector==='#itinerary-share-status'?{hidden:true,classList:{toggle(){}}}:null,querySelectorAll:()=>[]};
  await openItinerarySharing({store:{user:{id:'member'},rpc:async()=>({enabled:true,slug,token:'a'.repeat(64)})},snapshot:{...sample(),participants:[{user_id:'member',active:true,role:'user'}]},dialogs:{present:async options=>options.onMount(form)},toast(){},allowInvitations:false,...(allowPreview?{}:{allowPreview:false})});
  assert.equal((rendered.match(/<input /g)||[]).length,1);assert.equal(rendered.includes('Preview read-only itinerary'),allowPreview);assert.equal(rendered.includes('share-url-row'),allowPreview);
 }}finally{globalThis.location=previous;}
});
test('clicking expanded journey text collapses inline while nested file/edit controls remain usable',()=>{
 let focused=0;const details={open:true,querySelector:()=>({focus:()=>focused++})},body={closest:()=>details};
 const event=interactive=>({target:{closest:selector=>selector==='[data-pocket-collapse-transport]'?body:interactive?{}:null}});
 assert.equal(collapsePocketTransport(event(true)),false);assert.equal(details.open,true);assert.equal(focused,0);
 assert.equal(collapsePocketTransport(event(false)),true);assert.equal(details.open,false);assert.equal(focused,1);assert.equal(collapsePocketTransport(event(false)),false);
});

test('separate dense geographic clusters receive individually fitted, numbered detail maps',async()=>{
 const snapshot=sample();snapshot.places=[
  {id:'a',title:'Temple',category:'attractions',lat:15.5,lng:73.8},
  {id:'b',title:'Market',category:'shopping',lat:15.5001,lng:73.8001},
  {id:'c',title:'Cafe',category:'food',lat:15.5002,lng:73.8002},
  {id:'d',title:'Waterfall',category:'nature',lat:15.1,lng:74.3}
 ];snapshot.entries=snapshot.places.map((p,i)=>({id:'e'+i,place_id:p.id,date:'2026-12-05',position:i}));
 const model=pocketPdfMapModel(snapshot);assert.equal(model.clustered,true);assert.equal(model.panels.length,2);
 assert.deepEqual(model.panels.map(p=>p.pins.map(pin=>pin.number)),[[1,2,3],[4]]);
 assert.ok(model.panels[0].zoom>model.zoom);assert.equal(model.panels[1].zoom,10);
 for(const panel of model.panels)for(let i=0;i<panel.pins.length;i++){
  const pin=panel.pins[i];assert.ok(pin.x>=48&&pin.x<=panel.width-48);assert.ok(pin.y>=48&&pin.y<=panel.height-48);
  for(const other of panel.pins.slice(i+1))assert.ok(Math.hypot(pin.labelX-other.labelX,pin.labelY-other.labelY)>=32-1e-7);
 }
 const html=pocketPdfOverview(snapshot,{mapTiles:{sources:new Map(),failed:0}});assert.match(html,/pocket-pdf-map-grid is-clustered is-small-gallery/);assert.equal((html.match(/class="pocket-pdf-map" role="img"/g)||[]).length,2);
 const requested=[];const tiles=await resolvePocketPdfMapTiles(snapshot,{fetchTile:async url=>{requested.push(url);return new Response('pixels',{headers:{'content-type':'image/png'}});}});assert.deepEqual(new Set(requested),new Set(model.panels.flatMap(p=>p.tiles.map(t=>t.url))));tiles.release();
});

test('print pages own their ground and no map marker is an unnumbered coordinate dot',()=>{
 const html=pocketPdfDocument(sample(),{origin});assert.match(html,/@page\{size:A4;margin:0\}/);assert.match(html,/pocket-pdf-page\{[^}]*height:297mm/);assert.match(html,/pocket-pdf-page>\.pocket-pdf-page-scenery\{position:absolute/);assert.doesNotMatch(html,/bottom:-30mm|class="pocket-pdf-map-anchor"/);
});
