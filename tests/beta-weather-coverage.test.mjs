import test from 'node:test';
import assert from 'node:assert/strict';
import {weatherCoveragePlan,weatherCoverageTargets,resolveWeatherCoverage} from '../beta/weather-coverage.js';
import {weatherPlanGroups,weatherDaySummary,weatherPlanKey} from '../beta/weather-plan.js';
import {weatherClock,weatherLeadDays,weatherLocation} from '../beta/weather-data.js';
import {airQualityForHours} from '../beta/air-quality.js';
import {findWeatherNotices} from '../beta/weather-notices.js';
import {dayForecastHtml,weatherForecastAreas} from '../beta/itinerary-weather.js';
const date='2026-11-23',next='2026-11-24',now=Date.parse('2026-11-22T10:00:00Z');
const pin=(id,lat,lng,category='attractions')=>({id,title:id,lat,lng,category});
const sample=()=>({trip:{id:'t',start_date:date,end_date:'2026-11-25',timezone:'UTC',destinations:'Amritsar, Delhi'},days:[],places:[pin('temple',31.62,74.88),pin('stay',31.63,74.89,'stays'),pin('delhi',28.65,77.23)],entries:[{id:'visit',place_id:'temple',date,time:'09:00',duration:120},{id:'hotel',place_id:'stay',date,time:'15:00',arrival_date:next,arrival_time:'10:00'}],transports:[]});
const locator={read:target=>target.pin};
const resolve=(s=sample(),d=date)=>resolveWeatherCoverage(weatherCoveragePlan(s,d),locator);
const hour=(rows,time)=>rows.find(row=>row.time===time);
const forecast=(location,day=date,count=26,offset=0)=>({zone:location.zone,fetchedAt:now,hours:Array.from({length:count},(_,i)=>{const at=Date.parse(day+'T00:00:00Z')/1000+i*3600+offset;return {at,...weatherClock(at,location.zone),temp:i===22?3:20,feels:18,code:0,isDay:1,rain:10,rainMm:1,precipMm:1,gusts:12,snow:0};})});
const summary=(rows,read=location=>forecast(location))=>weatherDaySummary(weatherPlanGroups(rows,read));
test('each ordinary day has 24 contiguous assignments; evenings use the hotel and visits take priority',()=>{
 const rows=resolve(),start=Date.parse(date+'T00:00:00Z')/1000;
 assert.equal(rows.length,24);rows.forEach((row,i)=>{assert.equal(row.startAt,start+i*3600);assert.equal(row.endAt,start+(i+1)*3600);assert.ok(row.location);});
 assert.equal(hour(rows,'09:00').location.name,'temple');assert.equal(hour(rows,'09:00').basis,'visit');
 assert.equal(hour(rows,'21:00').location.name,'stay');assert.equal(hour(rows,'23:00').basis,'stay');
 assert.equal(hour(rows,'00:00').basis,'stay-area');
 const value=summary(rows);assert.deepEqual(value.coverage,{total:24,covered:24,estimated:13});assert.equal(value.fullDay,true);assert.equal(value.row.min,3);assert.equal(value.row.rainMm,24);
});
test('timed places override an existing stay without displacing that hotel for the remaining hours',()=>{
 const s=sample();s.entries[1].date='2026-11-22';s.places[0]=pin('temple',32.5,75.6);
 const rows=resolve(s);assert.equal(hour(rows,'10:00').location.name,'temple');assert.equal(hour(rows,'19:00').location.name,'stay');
});
test('no stay or transport still covers 24 hours using the known local area and labels gaps as estimates',()=>{
 const s=sample();s.entries.pop();const rows=resolve(s);assert.equal(rows.length,24);assert.ok(rows.every(row=>row.location));
 assert.equal(hour(rows,'09:00').estimated,false);assert.equal(hour(rows,'23:00').basis,'day-area');assert.equal(hour(rows,'23:00').estimated,true);
});
test('stay-only days and days between visits use saved context rather than dropping all hours',()=>{
 const s=sample();s.entries=s.entries.filter(row=>row.id==='hotel');assert.ok(resolve(s).every(row=>row.location.name==='stay'));
 s.entries[0].date='2026-11-22';s.entries[0].arrival_date='2026-11-25';assert.ok(resolve(s,next).every(row=>row.basis==='stay'));
 s.entries=[{id:'v',place_id:'temple',date,time:'10:00'}];assert.ok(resolve(s,next).every(row=>row.location.name==='temple'&&row.estimated));
});
test('overnight transport fills both calendar days and a distant arrival supersedes the old hotel',()=>{
 const s=sample();s.entries[1].date='2026-11-22';s.entries[1].arrival_date='2026-11-25';
 s.entries.push({id:'dest',place_id:'delhi',date:next});s.transports.push({id:'bus',from_entry_id:'visit',to_entry_id:'dest',departure_date:date,departure_time:'19:00',arrival_date:next,arrival_time:'08:00'});
 const first=resolve(s),second=resolve(s,next);
 assert.equal(hour(first,'21:00').basis,'journey-area');assert.equal(hour(first,'21:00').location.name,'temple');
 assert.equal(hour(second,'06:00').location.name,'delhi');assert.equal(hour(second,'06:00').basis,'journey-area');
 assert.equal(hour(second,'08:00').basis,'visit');assert.equal(hour(second,'21:00').location.name,'delhi');assert.equal(hour(second,'21:00').estimated,true);
 assert.equal(new Set(first.concat(second).filter(row=>row.basis==='journey-area').map(row=>row.location.name)).size,2);
});
test('legacy tickets retain an origin-area estimate without inventing an arrival coordinate',()=>{
 const s=sample();s.entries=[{id:'legacy',place_id:'temple',date,time:'19:00',arrival_date:next,arrival_time:'08:00'}];s.places[0].category='transport';
 const rows=resolve(s,next);assert.equal(hour(rows,'06:00').basis,'journey-area');assert.equal(hour(rows,'06:00').location.name,'temple');assert.ok(hour(rows,'06:00').estimated);
});
test('empty days can use a district/taluka hint through the existing locator and never require POI geocoding',()=>{
 const s=sample();s.entries=[];s.places=[];s.days=[{date,taluka:'Kutch'}];const plan=weatherCoveragePlan(s,date);
 assert.equal(weatherCoverageTargets(plan).length,1);assert.equal(plan.points[0].target.title,'Kutch');
 const local={...weatherLocation(pin('Kutch',23.7,69.7),'UTC'),approximate:true};const rows=resolveWeatherCoverage(plan,{read:()=>local});assert.equal(rows.length,24);assert.ok(rows.every(row=>row.location.key===local.key&&row.estimated));
});
test('deleted records are excluded, edits change the assignment signature, and source data stays untouched',()=>{
 const s=sample(),before=JSON.stringify(s),old=weatherPlanKey(resolve(s));assert.equal(JSON.stringify(s),before);
 s.entries[0].time='12:00';assert.notEqual(weatherPlanKey(resolve(s)),old);
 s.entries[1].deleted=true;assert.ok(resolve(s).every(row=>row.location.name!=='stay'));s.places[0].deleted=true;assert.ok(resolve(s).every(row=>!row.location));
 assert.equal(weatherCoveragePlan(s,'2026-11-21'),null);
});
test('rain after 7pm and the last hour ending at midnight are included exactly once',()=>{
 const rows=resolve(),read=location=>{const value=forecast(location);value.hours.forEach(row=>row.rainMm=row.time==='00:00'&&row.date===next?6:row.time==='22:00'?4:0);return value;};
 const value=summary(rows,read);assert.equal(value.row.rainMm,10);assert.equal(value.row.periodHours.length,24);assert.equal(value.row.periodHours.at(-1).date,next);
});
test('day weather charts all 24 assigned hours and marks only severe forecast windows',()=>{
 const rows=resolve(),read=location=>{
  const value=forecast(location);
  for(const hour of value.hours){hour.rainMm=0;hour.rain=0;}
  if(location.name==='temple'){
   Object.assign(value.hours[10],{rain:15,rainMm:.5});
   value.hours[10].code=71;
  }
  if(location.name==='stay'){
   value.hours[17].code=75;
   Object.assign(value.hours[22],{rain:90,rainMm:8});
  }
  return value;
 };
 const groups=weatherPlanGroups(rows,read),html=dayForecastHtml({groups,date,trip:sample().trip,read,selectedAt:rows[9].startAt});
 assert.equal([...html.matchAll(/data-weather-hour=/g)].length,24);
 assert.match(html,/Hourly temperature and precipitation chance/);
 assert.match(html,/23:00/);
 const impacts=[...html.matchAll(/<li([^>]*)>.*?<strong>(.*?)<\/strong> · (.*?)<\/span><\/li>/g)].map(([,attrs,label,time])=>({attrs,label,time}));
 const early=weatherLeadDays(date,'UTC')>3;
 assert.deepEqual(impacts,[{attrs:'',label:'Light rain possible',time:early?'Morning':'09:00–10:00'},{attrs:'',label:'Light snow',time:early?'Morning':'10:00–11:00'},
  {attrs:' data-weather-severe',label:'Heavy snow',time:early?'Afternoon':'17:00–18:00'},
  {attrs:' data-weather-severe',label:'Heavy rain',time:early?'Evening':'21:00–22:00'}]);
 assert.match(html,/data-weather-hour="\d+" data-weather-severe/);
 assert.match(html,/weather-hour-selection">09:00/);
});
test('half-hour offsets preserve 24 hours of precipitation instead of counting 25 full periods',()=>{
 const value=summary(resolve(),location=>forecast(location,date,27,-1800));assert.equal(value.row.rainMm,24);assert.equal(value.coverage.covered,24);
});
test('DST days contain 23 or 25 actual hours and retain distinct repeated hours',()=>{
 for(const [day,count] of [['2026-03-08',23],['2026-11-01',25]]){
  const s=sample();s.trip={...s.trip,start_date:day,end_date:day,timezone:'America/New_York'};s.entries=[{id:'v',place_id:'temple',date:day,time:'12:00'}];
  const rows=resolve(s,day);assert.equal(rows.length,count);assert.equal(rows.at(-1).endAt-rows[0].startAt,count*3600);assert.equal(rows[0].time,'00:00');
  if(count===25)assert.equal(rows.filter(row=>row.time==='01:00').length,2);
 }
});
test('cross-zone temperatures and AQI match actual instants, even on a different local date',()=>{
 const rows=resolve(),location={...rows[0].location,key:'west',zone:'America/Los_Angeles'},first={...rows[0],location},value=forecast(location,date,1),groups=weatherPlanGroups([first],()=>value);
 assert.ok(groups[0].row);assert.equal(groups[0].row.hours[0].date,'2026-11-22');
 const air={hours:[{at:value.hours[0].at,date:'2026-11-22',aqi:120}],fetchedAt:now};
 assert.equal(airQualityForHours(air,date,value.hours),null);assert.equal(airQualityForHours(air,date,value.hours,{absolute:true}).aqi,120);
});
test('missing forecasts stay partial instead of implying zero rain or complete coverage',()=>{
 const rows=resolve(),read=location=>location.name==='stay'?null:forecast(location),value=summary(rows,read);
 assert.equal(value.partial,true);assert.equal(value.coverage.covered,2);assert.equal(value.coverage.total,24);
 const html=dayForecastHtml({groups:weatherPlanGroups(rows,read),date,trip:sample().trip,read});assert.match(html,/Some forecast details are unavailable/);assert.match(html,/Partial forecast/);
});
test('evening warnings use the assigned stay hours; estimates are disclosed without individual place rows',()=>{
 const rows=resolve().filter(row=>row.location.name==='stay'),location=rows[0].location,value=forecast(location);value.hours[22].code=95;
 const notices=findWeatherNotices({owner:'u',trip:sample().trip,dates:[date],location,forecast:value,scopes:{[date]:rows},now});assert.ok(notices.some(row=>row.kind==='storm'));assert.match(notices[0].detail,/estimated stay or travel areas/);
 const read=location=>forecast(location),html=dayForecastHtml({groups:weatherPlanGroups(resolve(),read),date,trip:sample().trip,read});assert.match(html,/Full-day forecast/);assert.match(html,/Weather throughout your day, from morning to night\./);assert.doesNotMatch(html,/gaps|stay or area estimates|scheduled windows/);assert.doesNotMatch(html,/data-weather-area-index|Forecasts for your stops|temple|stay booking/);
});

test('forecast city labels deduplicate areas and omit individual businesses or uncertain nearby labels',()=>{
 const groups=[{location:{name:'Golden Temple',area:'Amritsar'}},{location:{name:'Museum',area:'Amritsar'}},{location:{name:'Station',area:'Delhi'}},{location:{name:'Hotel',area:'near Private Hotel · stay area'}},{location:{name:'Another private attraction'}}];
 assert.deepEqual(weatherForecastAreas(groups),['Amritsar','Delhi']);
 assert.deepEqual(weatherForecastAreas([{location:{area:'Amritsar · stay area'}}]),['Amritsar']);
});
test('area labels can use explicit city context but never list every trip destination or guess ambiguous hints',()=>{
 assert.deepEqual(weatherForecastAreas([{location:{name:'Private hotel'},scopes:[{target:{hints:['Amritsar'],cities:['Delhi','Amritsar']}}]}]),['Amritsar']);
 assert.deepEqual(weatherForecastAreas([{location:{name:'Private hotel'},scopes:[{target:{hints:['Delhi','Amritsar'],cities:['Delhi','Amritsar']}}]}]),[]);
});
