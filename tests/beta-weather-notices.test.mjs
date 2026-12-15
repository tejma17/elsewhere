import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {weatherLocation,weatherTripVisible,weatherLeadDays,rainfallSummary,normaliseForecast} from '../beta/weather-data.js';
import {findWeatherNotices,createWeatherNoticeLedger,createWeatherNoticeQueue} from '../beta/weather-notices.js';
import {weatherNoticeHtml,forecastDetailsHtml,handleWeatherAction,mountPlaceDetailWeather} from '../beta/itinerary-weather.js';
import {itineraryOnly} from '../public/js/itinerary-reader.js';
import {pocketPdfDocument} from '../beta/itinerary-pdf.js';

const now=Date.parse('2026-11-22T09:00:00Z'),date='2026-11-23';
const trip={id:'trip-a',start_date:'2026-11-22',end_date:'2026-11-24',timezone:'UTC'};
const location=weatherLocation({lat:15.5,lng:73.8,title:'Coastal walk'},'UTC');
const forecast=(values={},fetchedAt=now)=>({fetchedAt,hours:Array.from({length:24},(_,i)=>({at:Date.parse(`${date}T00:00:00Z`)/1000+i*3600,date,time:`${String(i).padStart(2,'0')}:00`,rainMm:values.rain>70?2:.1,temp:25,feels:26,rain:20,code:2,snow:0,gusts:10,...values}))});
const find=(values={},options={})=>findWeatherNotices({owner:'user-a',trip,dates:[date],location,forecast:forecast(values),now,...options});
const storage=()=>{const data=new Map();return {getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value)};};

test('disruptive rain amounts produce a notice and a forecast probability rise is described accurately',()=>{
 assert.equal(find({rain:70}).length,0);
 const [first]=find({rain:85});assert.equal(first.kind,'rain');assert.equal(first.worsened,false);assert.doesNotMatch(first.detail,/rose/);
 const [changed]=find({rain:85},{previous:forecast({rain:35},now-3600001)});
 assert.equal(changed.worsened,true);assert.match(changed.detail,/35% to 85%/);
 const [improved]=find({rain:75},{previous:forecast({rain:95},now-3600001)});
 assert.equal(improved.worsened,false);assert.doesNotMatch(improved.detail,/rose/);
});
test('storms, freezing precipitation, disruptive gusts, heat and substantial snow remain forecast risks',()=>{
 const items=find({code:96,rain:90,gusts:65,temp:41,feels:44,snow:.3});
 assert.deepEqual(items.map(item=>item.kind),['rain','storm','wind','heat','snow']);
 assert.match(items.find(item=>item.kind==='storm').title,/hail/);
 assert.match(items.find(item=>item.kind==='heat').detail,/41°C · feels like 44°C/);
 assert.doesNotMatch(JSON.stringify(items),/cyclone|heat.?wave|official warning/i);
 assert.equal(find({code:66})[0].kind,'ice');
 assert.equal(find({gusts:59,temp:39,feels:41,snow:.1}).length,0);
});
test('missing measurements never become invented heat, rain or wind',()=>{
 assert.deepEqual(find({temp:null,feels:null,rain:null,gusts:null,snow:null,code:null}),[]);
 assert.match(find({temp:null,feels:43})[0].detail,/feels like 43°C/);
});
test('high probability of light rain and unavailable rain amounts never trigger a risk dialog',()=>{
 assert.deepEqual(find({rain:99,rainMm:.1}),[]);
 assert.deepEqual(find({rain:99,rainMm:null}),[]);
 assert.equal(find({rain:40,rainMm:8})[0].kind,'rain','a disruptive amount remains a possible risk even with lower occurrence probability');
});
test('rain amount, a rolling wet spell and duration each provide independent disruption evidence',()=>{
 const short=forecast({rain:80,rainMm:.1});for(let i=10;i<13;i++)short.hours[i].rainMm=5;
 assert.equal(find({},{forecast:short})[0].rainThreeHour,15);
 const long=forecast({rain:80,rainMm:.1});for(let i=10;i<14;i++)long.hours[i].rainMm=1.2;
 assert.equal(find({},{forecast:long})[0].title,'Several hours of rain');
 long.hours[12].rainMm=null;assert.deepEqual(find({},{forecast:long}),[],'missing rain observations must break an inferred continuous spell');
});
test('forecast gaps break consecutive and rolling rainfall periods',()=>{
 const hours=[0,1,4,5].map(at=>({at:at*3600,rainMm:1.2}));
 assert.equal(rainfallSummary(hours).longest,2);assert.equal(rainfallSummary(hours).threeHour,2.4);
});
test('increasing rain amounts can re-alert independently of unchanged probability',()=>{
 const ledger=createWeatherNoticeLedger({storage:storage(),now:()=>now}),initial=find({rain:85,rainMm:1.5});ledger.acknowledge(initial);
 assert.equal(ledger.select(find({rain:85,rainMm:1.6})).length,0);
 assert.equal(ledger.select(find({rain:85,rainMm:3})).length,1);
 assert.equal(find({rain:85,rainMm:3},{previous:forecast({rain:85,rainMm:1.5},now-3600001)})[0].worsened,true);
 const legacy=forecast({rain:85,rainMm:null},now-3600001);
 assert.equal(find({rain:85,rainMm:3},{previous:legacy})[0].worsened,false,'newly available measurements are not falsely described as a weather change');
});
test('near-term dialogs stop after three local days while distant forecasts remain explicit outlooks',()=>{
 assert.equal(weatherLeadDays('2026-11-25','UTC',now),3);
 assert.equal(weatherLeadDays('2026-11-26','UTC',now),4);
 const future='2026-11-28',value=forecast({rain:90,rainMm:8});value.zone='UTC';
 value.hours=value.hours.map(row=>({...row,date:future,at:row.at+5*86400}));
 assert.deepEqual(find({},{dates:[future],trip:{...trip,end_date:'2026-11-30'},forecast:value}),[]);
 const RealDate=globalThis.Date;let html;
 try{globalThis.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}};html=forecastDetailsHtml({location,date:future,time:'12:00',forecast:value});}finally{globalThis.Date=RealDate;}
 assert.match(html,/Early outlook/);assert.match(html,/About this forecast/);assert.match(html,/8 mm/);assert.doesNotMatch(html,/Times in|hour ending at each shown time/);
});
test('ending-hour precipitation is assigned to the preceding local date, including midnight',()=>{
 const stamp=Date.parse('2026-11-23T00:00:00Z')/1000;
 const value=normaliseForecast({hourly:{time:[stamp-3600,stamp,stamp+3600],temperature_2m:[25,25,25],rain:[0,8,0],showers:[0,0,0],snowfall:[0,0,0]}},'UTC',now);
 assert.equal(value.hours[1].periodDate,'2026-11-22');
 assert.equal(find({},{dates:['2026-11-23'],forecast:value}).length,0);
 assert.equal(find({},{dates:['2026-11-22'],forecast:value})[0].rainPeak,8);
});
test('legacy probability-only acknowledgements cannot suppress a new amount-based warning',()=>{
 const item=find({rain:85,rainMm:2})[0],ledger=createWeatherNoticeLedger({storage:{getItem:()=>JSON.stringify({[item.ackKey]:{value:99,at:now}})},now:()=>now});
 assert.equal(ledger.select([item]).length,1);
});
test('past/archived trips, unscheduled days and dates outside the trip or forecast horizon never warn',()=>{
 assert.equal(weatherTripVisible({...trip,end_date:'2026-11-21'},now),false);
 assert.equal(weatherTripVisible({...trip,end_date:'2026-11-22'},now),true);
 assert.equal(weatherTripVisible({...trip,archived:true},now),false);
 for(const options of [{trip:{...trip,end_date:'2026-11-21'}},{trip:{...trip,archived:true}},{dates:['unscheduled']},{dates:['2026-11-21']},{dates:['2026-11-25']},{dates:['2026-12-09'],trip:{...trip,end_date:'2026-12-10'}}])assert.deepEqual(find({rain:90},options),[]);
});
test('current-day hazards exclude elapsed hours and respect the forecast day timestamps',()=>{
 const today='2026-11-22',current=forecast({rain:90});
 current.hours=current.hours.map((row,i)=>({...row,date:today,at:Date.parse(`${today}T00:00:00Z`)/1000+i*3600,rain:i<9?95:20,rainMm:i<9?2:.1}));
 assert.deepEqual(find({},{dates:[today],forecast:current}),[]);
 current.hours[10].rain=85;current.hours[10].rainMm=8;
 assert.equal(find({},{dates:[today],forecast:current})[0].value,85);
});
test('stale, offline fallback, malformed or future cache stamps never generate warnings',()=>{
 for(const value of [{...forecast({rain:90}),stale:true},forecast({rain:90},now-3600000),forecast({rain:90},now+60001),{...forecast({rain:90}),fetchedAt:undefined}]){
  assert.deepEqual(find({},{forecast:value}),[]);
 }
 assert.deepEqual(find({},{forecast:{...forecast({rain:90}),fetchedAt:null}}),[]);
 const upcoming={...trip,start_date:'2026-11-23'};
 assert.equal(find({rain:90},{trip:upcoming,forecast:forecast({rain:90},now-23*3600000)}).length,1);
 assert.deepEqual(find({rain:90},{trip:upcoming,forecast:forecast({rain:90},now-24*3600000)}),[]);
});
test('acknowledgement survives reloads and only material worsening repeats, isolated by account and trip',()=>{
 const saved=storage(),ledger=createWeatherNoticeLedger({storage:saved,now:()=>now}),initial=find({rain:72});
 ledger.acknowledge(initial);
 const reopened=createWeatherNoticeLedger({storage:saved,now:()=>now});
 assert.equal(reopened.select(find({rain:80})).length,0);
 assert.equal(reopened.select(find({rain:92})).length,1,'gradual increases are compared with the last shown value');
 assert.equal(reopened.select(find({rain:72},{owner:'user-b'})).length,1);
 assert.equal(reopened.select(find({rain:72},{trip:{...trip,id:'trip-b'}})).length,1);
 assert.equal(reopened.select(find({rain:75},{location:{...location,key:'another-stop'}})).length,0,'later batches at other stops do not repeat the same day and risk');
 reopened.acknowledge(find({rain:92}));assert.equal(reopened.select(find({rain:80})).length,0);
});
test('private browsing and corrupt storage never break forecasts or acknowledgement',()=>{
 const ledger=createWeatherNoticeLedger({storage:{getItem:()=>'{bad',setItem:()=>{throw Error('quota');}},now:()=>now});
 const items=find({rain:85});assert.equal(ledger.select(items).length,1);assert.doesNotThrow(()=>ledger.acknowledge(items));assert.equal(ledger.select(items).length,0);
});
function queueFixture(){
 let blocked=true,scope={owner:'user-a',tripId:'trip-a'},shown=[],valid=true;
 const ledger=createWeatherNoticeLedger({storage:storage(),now:()=>now});
 const queue=createWeatherNoticeQueue({ledger,current:()=>scope,blocked:()=>blocked,eligible:()=>valid,present:async items=>{shown.push(items);return true;},schedule:()=>{}});
 return {queue,ledger,shown,setBlocked:value=>blocked=value,setScope:value=>scope=value,setValid:value=>valid=value};
}
test('automatic dialog waits for an open editor, merges duplicates and acknowledges only when shown',async()=>{
 const fixture=queueFixture(),items=find({rain:85});fixture.queue.offer(items);fixture.queue.offer(items);await fixture.queue.flush();
 assert.equal(fixture.shown.length,0);assert.equal(fixture.ledger.select(items).length,1);
 fixture.setBlocked(false);await fixture.queue.flush();assert.equal(fixture.shown.length,1);assert.equal(fixture.shown[0].length,1);
 assert.equal(fixture.ledger.select(items).length,0);fixture.queue.offer(items);await fixture.queue.flush();assert.equal(fixture.shown.length,1);
});
test('leaving the trip, switching accounts or expiry discards pending warnings without acknowledging them',async()=>{
 for(const invalidate of [fixture=>fixture.setScope(null),fixture=>fixture.setScope({owner:'user-b',tripId:'trip-a'}),fixture=>fixture.setScope({owner:'user-a',tripId:'trip-b'}),fixture=>fixture.setValid(false)]){
  const fixture=queueFixture(),items=find({rain:85});fixture.queue.offer(items);invalidate(fixture);fixture.setBlocked(false);await fixture.queue.flush();assert.equal(fixture.shown.length,0);assert.equal(fixture.ledger.select(items).length,1);
 }
});
test('a calmer refresh removes an unshown warning',async()=>{
 const fixture=queueFixture();fixture.queue.offer(find({rain:90}));
 fixture.queue.offer([],{owner:'user-a',tripId:trip.id,locationKey:location.key,dates:[date],fetchedAt:now+1});
 fixture.setBlocked(false);await fixture.queue.flush();assert.equal(fixture.shown.length,0);
});
test('failed presentation does not acknowledge risks or lose the warning',async()=>{
 const ledger=createWeatherNoticeLedger({storage:storage(),now:()=>now});let succeed=false;
 const queue=createWeatherNoticeQueue({ledger,current:()=>({owner:'user-a',tripId:trip.id}),blocked:()=>false,present:()=>succeed,schedule:()=>{}}),items=find({rain:90});
 queue.offer(items);await queue.flush();assert.equal(ledger.select(items).length,1);succeed=true;await queue.flush();assert.equal(ledger.select(items).length,0);
});
test('dialog groups areas, escapes content and labels model forecasts and retrieval time',()=>{
 const first=find({rain:90}),html=weatherNoticeHtml([...first,{...first[0],location:{...location,name:'<img src=x>'}}]);
 assert.equal((html.match(/<article /g)||[]).length,1);assert.match(html,/&lt;img src=x&gt;/);assert.doesNotMatch(html,/<img src=x>/);
 assert.match(html,/not official weather warnings/);assert.match(html,/Retrieved/);assert.match(html,/Open-Meteo/);
});
test('stale controls cannot open past trip weather and place detail slots stay hidden',async()=>{
 const old={...trip,end_date:'2020-01-01'},source={dataset:{weatherTrip:JSON.stringify(old),weatherDate:'2020-01-01'}};
 assert.equal(await handleWeatherAction({action:'itinerary-weather',source,dialogs:{present:()=>assert.fail('past weather dialog')}}),true);
 const slot={hidden:true},form={querySelector:()=>slot};mountPlaceDetailWeather(form,{trip:old},{id:'p'},null);assert.equal(slot.hidden,true);assert.equal(slot.innerHTML,undefined);
});
test('read-only and PDF allowlists discard source weather and alert properties',async()=>{
 const secret='DO_NOT_EXPORT_WEATHER',snapshot={trip:{...trip,name:'Test trip',destinations:'Goa',appearance_theme:'tropical',weather:secret},days:[{date,weather:secret}],places:[{id:'p',title:'Beach walk',category:'nature',weather:secret}],entries:[{id:'e',place_id:'p',date,weather:secret}],transports:[],weather:secret,weatherAlerts:[secret]};
 assert.doesNotMatch(JSON.stringify(itineraryOnly(snapshot)),new RegExp(secret));
 assert.doesNotMatch(pocketPdfDocument(snapshot,{origin:'https://elsewhere.web.app',offline:true}),new RegExp(secret+'|weather-notice-sheet|itinerary-place-weather'));
 const css=await readFile(new URL('../beta/itinerary-weather.css',import.meta.url),'utf8');assert.match(css,/@media print\{\.weather-notice-sheet\{display:none!important\}\}/);
});
