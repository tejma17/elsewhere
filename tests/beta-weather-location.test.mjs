import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createWeatherLocator,weatherTarget} from '../beta/weather-location.js';
import {captureItineraryViewport,restoreItineraryViewport} from '../beta/itinerary-viewport.js';
const zone='Asia/Kolkata',point=(name,lat,lng)=>({name,latitude:lat,longitude:lng,timezone:zone,population:1000000});
const cities={Amritsar:[point('Amritsar',31.634,74.872)],Delhi:[point('Delhi',28.65,77.23)],Dalhousie:[point('Dalhousie',32.54,75.97)]};
const storage=()=>{const m=new Map();return {get length(){return m.size;},key:i=>[...m.keys()][i],getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
const snapshot=(destinations='Delhi, Amritsar, Dalhousie')=>({trip:{id:'test',destinations,timezone:zone},days:[{date:'2026-11-23'}],entries:[{id:'e',place_id:'p',date:'2026-11-23'}],places:[{id:'p',title:'Harbans Lal Kulcha Shop',notes:'',tags:[]}]});
const target=s=>weatherTarget(s.places[0],s.entries[0],s,zone);
const fetcher=async url=>{assert.equal(new URL(url).origin,'https://geocoding-api.open-meteo.com');return {ok:true,json:async()=>({results:cities[new URL(url).searchParams.get('name')]||[]})};};
test('day city context locates an unpinned business without any POI lookup or saved data changes',async()=>{
 const s=snapshot();s.days[0].notes='Explore Amritsar';const before=JSON.stringify(s),saved=storage();let calls=0;
 const locator=createWeatherLocator({storage:saved,fetcher:async url=>{calls++;assert.doesNotMatch(url,/Explore|Kulcha/);return fetcher(url);},search:()=>assert.fail('POI search forbidden')});
 const [a,b]=await Promise.all([locator.resolve(target(s)),locator.resolve(target(s))]);assert.equal(a.area,'Amritsar');assert.equal(a.method,'day-city');assert.deepEqual(a,b);assert.equal(calls,1);assert.equal(JSON.stringify(s),before);
 const reopened=createWeatherLocator({storage:saved,fetcher:()=>assert.fail('cached area should not query')});assert.deepEqual(await reopened.resolve(target(s)),a);
});
test('single-city trips never send private notes or booking references to a provider',async()=>{
 const s=snapshot('Amritsar');s.places[0].notes='Private booking reference not for weather lookup';let calls=0;
 const locator=createWeatherLocator({storage:storage(),fetcher:async url=>{calls++;assert.doesNotMatch(url,/Private|booking|Harbans/);return fetcher(url);}});
 assert.equal((await locator.resolve(target(s))).area,'Amritsar');assert.equal(calls,1);
});
test('explicit city context overrides earlier stops in another city',async()=>{
 const s=snapshot();s.places[0].notes='Dalhousie';s.places.push({id:'near',title:'Earlier stop',lat:31.63,lng:74.87});s.entries.push({id:'near',place_id:'near',date:'2026-11-23'});
 assert.equal((await createWeatherLocator({storage:storage(),fetcher}).resolve(target(s))).area,'Dalhousie');
});
test('saved pins stay unchanged and supply a city label using shared provider matches',async()=>{
 const s=snapshot('Amritsar');Object.assign(s.places[0],{lat:31.63,lng:74.87});const before=JSON.stringify(s),locator=createWeatherLocator({storage:storage(),fetcher});
 const t=target(s);assert.equal(locator.read(t).lat,31.63);const result=await locator.resolve(t);assert.equal(result.area,'Amritsar');assert.equal(result.lat,31.63);assert.equal(result.lng,74.87);assert.equal(result.approximate,undefined);assert.equal(JSON.stringify(s),before);
});
test('one city lookup is reused for many places and across browser clients',async()=>{
 const saved=storage(),s=snapshot('Amritsar');let calls=0;const counted=async url=>{calls++;return fetcher(url);};const locator=createWeatherLocator({storage:saved,fetcher:counted});
 for(let i=0;i<15;i++){s.places[0].title='Stop '+i;assert.equal((await locator.resolve(target(s))).area,'Amritsar');}
 const reopened=createWeatherLocator({storage:saved,fetcher:counted});s.places[0].title='Another stop';await reopened.resolve(target(s));assert.equal(calls,1);
});
test('ambiguous businesses on multi-city days remain unresolved instead of spending Geoapify quota',async()=>{
 const s=snapshot(),locator=createWeatherLocator({storage:storage(),fetcher,search:()=>assert.fail('never call business search')});assert.equal(await locator.resolve(target(s)),null);
});
test('conflicting day context cannot assign the first trip city',async()=>{
 const s=snapshot();s.days[0].notes='Delhi to Amritsar';s.places.push({id:'a',lat:28.65,lng:77.23},{id:'b',lat:31.63,lng:74.87});s.entries.push({id:'a',place_id:'a',date:s.entries[0].date},{id:'b',place_id:'b',date:s.entries[0].date});assert.equal(await createWeatherLocator({storage:storage(),fetcher}).resolve(target(s)),null);
});
test('provider place search accepts exact settlement matches, rejects fuzzy prefixes and ambiguous names',async()=>{
 const s=snapshot('');s.places[0].title='Amritsar';assert.equal((await createWeatherLocator({storage:storage(),fetcher}).resolve(target(s))).area,'Amritsar');
 const wrong=createWeatherLocator({storage:storage(),fetcher:async()=>({ok:true,json:async()=>({results:[point('Amritsar Other',31.6,74.8)]})})});assert.equal(await wrong.resolve(target(s)),null);
 const duplicate=createWeatherLocator({storage:storage(),fetcher:async()=>({ok:true,json:async()=>({results:[point('Amritsar',31.6,74.8),point('Amritsar',20,80)]})})});assert.equal(await duplicate.resolve(target(s)),null);
});
test('an active stay provides a labelled fallback without overriding explicit city information',async()=>{
 const s=snapshot();s.places.push({id:'hotel',title:'Amritsar stay',category:'stays',lat:31.63,lng:74.87});s.entries.push({id:'hotel',place_id:'hotel',date:'2026-11-22',arrival_date:'2026-11-24'});
 const locator=createWeatherLocator({storage:storage(),fetcher});assert.equal((await locator.resolve(target(s))).method,'stay-area');
 s.places[0].notes='Dalhousie';assert.equal((await locator.resolve(target(s))).area,'Dalhousie');
});
test('negative results, offline behavior, legacy POI caches and failures never trigger fallback services',async()=>{
 let calls=0;const s=snapshot('Unrecognised Area'),saved=storage(),t=target(s);saved.setItem('elsewhere:weather-area:v1:place:'+t.key,JSON.stringify({until:Date.now()+100000,value:{method:'place-name'}}));
 const locator=createWeatherLocator({storage:saved,fetcher:async()=>{calls++;return {ok:true,json:async()=>({results:[]})};}});assert.equal(locator.read(t),null);await locator.resolve(t);await locator.resolve(t);assert.equal(calls,2);
 assert.equal(await createWeatherLocator({storage:storage(),online:()=>false,fetcher:()=>assert.fail('offline')}).resolve(t),null);
 let failures=0;const failed=createWeatherLocator({storage:storage(),fetcher:()=>{failures++;throw Error('unavailable');}});await failed.resolve(t);await failed.resolve(t);assert.equal(failures,1);
});
test('weather integration has no map module import, quota reservation or external POI attribution',async()=>{
 const source=await readFile(new URL('../beta/itinerary-weather.js',import.meta.url),'utf8');assert.doesNotMatch(source,/reserveMapSearch|searchPlaces|\/js\/maps\.js|geoapify\.com/i);
});
function viewport(){
 const win={scrollY:700,innerHeight:800,location:{href:'https://test/beta/trip?tab=itinerary'},scrollTo({top}){this.scrollY=top;}};
 const day={dataset:{day:'2026-11-23'}},main={dataset:{tripId:'trip'},querySelector:()=>null};
 const entries=[{id:'a',y:800},{id:'b',y:900}].map(x=>({dataset:{entry:x.id},classList:{contains:()=>false},closest:()=>day,getBoundingClientRect:()=>({top:x.y-win.scrollY,bottom:x.y-win.scrollY+70}),move:value=>x.y=value}));
 const list={querySelectorAll:()=>entries},root={ownerDocument:{defaultView:win},querySelector:selector=>selector==='.beta-trip-main'?main:selector==='.pocket-itinerary'?list:selector==='.beta-trip-chrome'?{getBoundingClientRect:()=>({bottom:90})}:null,querySelectorAll:()=>entries};
 return {root,win,entries};
}
test('same-view redraw keeps the visible stop at its pixel offset, including a browser scroll clamp',()=>{
 const {root,win,entries}=viewport(),previous=captureItineraryViewport(root);entries[0].move(1000);win.scrollY=1200;restoreItineraryViewport(root,previous);assert.equal(win.scrollY,900);assert.equal(entries[0].getBoundingClientRect().top,100);
});
test('viewport restoration leaves navigation to a different screen alone',()=>{
 const {root,win}=viewport(),previous=captureItineraryViewport(root);win.location.href='https://test/beta/trip?tab=expenses';win.scrollY=0;restoreItineraryViewport(root,previous);assert.equal(win.scrollY,0);
});
