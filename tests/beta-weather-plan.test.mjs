import test from 'node:test';
import assert from 'node:assert/strict';
import {weatherDayPlan,weatherPlanGroups,weatherScopeForecast,weatherScopeHours,weatherPlanKey,resolveWeatherPlan,weatherDaySummary} from '../beta/weather-plan.js';
import {weatherLocation} from '../beta/weather-data.js';
import {forecastDetailsHtml,dayForecastHtml,weatherInfoHtml} from '../beta/itinerary-weather.js';
import {findWeatherNotices} from '../beta/weather-notices.js';
const date='2026-11-23',zone='UTC',now=Date.parse('2026-11-22T10:00:00Z');
const loc=(name,lat,lng,areaId=name)=>({...weatherLocation({lat,lng,title:name},zone),area:name,areaId});
const manali=loc('Manali',32.24,77.19),delhi=loc('Delhi',28.65,77.23),amritsar=loc('Amritsar',31.63,74.87);
const forecast=(minimum=0)=>({fetchedAt:now,zone,hours:Array.from({length:25},(_,i)=>({at:Date.parse(date+'T00:00:00Z')/1000+i*3600,date:i===24?'2026-11-24':date,periodDate:i===0?'2026-11-22':date,time:String(i%24).padStart(2,'0')+':00',temp:i===1?minimum:i<12?10:20,feels:15,code:0,gusts:5,rain:10,rainMm:0,snow:0,isDay:i>=7&&i<19?1:0}))});
const sample=()=>({trip:{id:'test',start_date:date,end_date:'2026-11-25',timezone:zone,destinations:'Manali, Delhi'},days:[],places:[{id:'m',title:'Manali',lat:32.24,lng:77.19},{id:'d',title:'Delhi',lat:28.65,lng:77.23}],entries:[{id:'m',place_id:'m',date},{id:'d',place_id:'d',date}],transports:[{id:'bus',from_entry_id:'m',to_entry_id:'d',departure_date:date,departure_time:'12:00',arrival_date:date,arrival_time:'19:00'}]});
const scope=(location,time='',duration=0,extra={})=>({id:location.name+time,date,zone,kind:'visit',location,time,duration,...extra});
test('Manali noon to Delhi 7pm never includes either city’s 1am minimum in the scheduled range',()=>{
 const s=sample(),before=JSON.stringify(s),plan=weatherDayPlan(s,date),rows=plan.map(row=>({...row,location:row.location.lat>30?manali:delhi})),groups=weatherPlanGroups(rows,()=>forecast(0));
 assert.equal(groups.length,2);assert.deepEqual(groups.map(group=>[group.name,group.scheduled.min,group.scheduled.max]),[['Manali',20,20],['Delhi',20,20]]);
 assert.equal(groups[0].outlook,null,'transport supplies the missing time for its linked endpoint');assert.equal(groups[0].fullDay,false);assert.equal(JSON.stringify(s),before);
});
test('a single untimed city uses one local outlook rather than combining extremes from all POIs',()=>{
 const other={...amritsar,key:'other',lat:31.64},rows=[scope(amritsar),scope(other)];let reads=0;
 const [group]=weatherPlanGroups(rows,location=>{reads++;return forecast(location===amritsar?8:1);});assert.equal(group.name,'Amritsar');assert.equal(group.fullDay,true);assert.equal(group.row.min,8);assert.ok(reads<=2);
});
test('scheduled and unscheduled stops stay separate and distant districts never collapse into one city',()=>{
 const [group]=weatherPlanGroups([scope(amritsar,'12:00'),scope({...amritsar,key:'p2'})],()=>forecast(0));assert.equal(group.scheduled.min,20);assert.equal(group.outlook.min,0);
 const remote={...amritsar,key:'remote',lat:32.5};assert.equal(weatherPlanGroups([scope(amritsar),scope(remote)],()=>forecast()).length,2);
});
test('visit duration includes overlapping forecast hours and time edits select cached data without any fetch',()=>{
 const value=forecast(),a=scope(amritsar,'11:30',90),b={...a,time:'16:00',duration:30};assert.deepEqual(weatherScopeHours(value,a).hours.map(row=>row.time),['11:00','12:00']);assert.equal(weatherScopeForecast(value,[a]).min,10);assert.equal(weatherScopeForecast(value,[b]).min,20);assert.notEqual(weatherPlanKey([a]),weatherPlanKey([b]));
});
test('rain accumulation is selected by its ending interval, not rain before departure',()=>{
 const value=forecast();value.hours[12].rainMm=9;value.hours[13].rainMm=.1;const row=weatherScopeForecast(value,[scope(manali,'12:00')]);assert.equal(row.rainMm,.1);assert.equal(row.periodHours[0].time,'13:00');
});
test('booked stays can supply otherwise empty days but do not override daytime plans',()=>{
 const s=sample();s.places.push({id:'hotel',title:'Manali stay',category:'stays',lat:32.24,lng:77.19});s.entries.push({id:'stay',place_id:'hotel',date:'2026-11-22',time:'16:00',arrival_date:date,arrival_time:'10:00'});
 const plan=weatherDayPlan(s,date),stay=plan.find(row=>row.kind==='stay');assert.equal(stay.start,'00:00');assert.equal(stay.end,'10:00');
 const rows=plan.map(row=>({...row,location:row.location.lat>30?manali:delhi})),groups=weatherPlanGroups(rows,()=>forecast(0));assert.equal(groups.find(group=>group.stay).inSummary,false);assert.equal(groups.filter(group=>group.inSummary).length,2);
 const [only]=weatherPlanGroups([rows.find(row=>row.kind==='stay')],()=>forecast(0));assert.equal(only.inSummary,true);assert.equal(only.row.min,0);
});
test('overnight journeys use each endpoint date and timezone; intermediate days do not invent positions',()=>{
 const s=sample();Object.assign(s.transports[0],{arrival_date:'2026-11-24',arrival_time:'07:00',arrival_timezone:'Asia/Kolkata'});
 assert.equal(weatherDayPlan(s,date).filter(row=>row.kind==='arrival').length,0);const [arrival]=weatherDayPlan(s,'2026-11-24');assert.equal(arrival.kind,'arrival');assert.equal(arrival.zone,'Asia/Kolkata');assert.equal(arrival.time,'07:00');assert.equal(arrival.target.zone,'Asia/Kolkata');
 s.transports[0].arrival_date='2026-11-25';assert.deepEqual(weatherDayPlan(s,'2026-11-24'),[]);
});
test('legacy tickets cannot assign their arrival forecast to the departure pin',()=>{
 const s=sample();s.transports=[];s.places[0].category='transport';Object.assign(s.entries[0],{time:'12:00',arrival_date:'2026-11-24',arrival_time:'07:00'});assert.equal(weatherDayPlan(s,date).find(row=>row.entryId==='m').kind,'departure');assert.deepEqual(weatherDayPlan(s,'2026-11-24'),[]);
});
test('deleted places, entries and transport never leak into weather or mutate source data',()=>{
 const s=sample();s.entries[0].deleted=true;s.transports[0].deleted=true;assert.deepEqual(weatherDayPlan(s,date).map(row=>row.entryId),['d']);s.places[1].deleted=true;assert.deepEqual(weatherDayPlan(s,date),[]);
});
test('missing and invalid local times never fabricate a scheduled value, including DST gaps',()=>{
 assert.equal(weatherScopeForecast(forecast(),[{...scope(manali,'02:30'),date:'2026-03-08',zone:'America/New_York'}]),null);
 const plan=weatherDayPlan(sample(),date),resolved=resolveWeatherPlan(plan,{read:()=>null});assert.ok(resolved.every(row=>row.location),'existing saved pins remain immediately usable');
});
test('detail sheet labels scheduled ranges and explains that the full-day strip extends beyond the plans',()=>{
 const html=forecastDetailsHtml({location:manali,date,forecast:forecast(0),scopes:[scope(manali,'12:00',60)]});assert.match(html,/During your plans/);assert.match(html,/<strong>20°<\/strong>/);assert.doesNotMatch(html,/>0–20°</);assert.match(html,/Full-day hourly forecast/);assert.match(html,/popover role="note"[^>]*>Uses scheduled visits and travel times\./);assert.doesNotMatch(html,/weather-schedule-context|Times in|journey between stops/);
 const full=forecastDetailsHtml({location:manali,date,forecast:forecast(0),scopes:[scope(manali)]});assert.match(full,/Full-day outlook/);assert.match(full,/Full-day outlook; visit times not set/);
});
test('automatic warnings respect scheduled windows and identify untimed area outlooks',()=>{
 const value=forecast();value.hours[1].code=96;value.hours[1].rainMm=10;const trip={id:'t',start_date:date,end_date:date,timezone:zone};
 const query={owner:'u',trip,dates:[date],location:manali,forecast:value,now};assert.deepEqual(findWeatherNotices({...query,scopes:{[date]:[scope(manali,'12:00')]}}),[]);
 assert.deepEqual(findWeatherNotices({...query,scopes:{[date]:[]}}),[]);
 const notices=findWeatherNotices({...query,scopes:{[date]:[scope(manali)]}});assert.ok(notices.length>0);assert.match(notices[0].detail,/Full-day area outlook/);assert.equal(notices[0].planKey,weatherPlanKey([scope(manali)]));
 value.hours[12].code=95;assert.equal(findWeatherNotices({...query,scopes:{[date]:[scope(manali,'12:00')]}})[0].kind,'storm');
});

test('transport-refined untimed endpoints cannot trigger overnight warnings in the integration plan',()=>{
 const s=sample(),value=forecast();value.hours[1].code=96;
 const plan=weatherDayPlan(s,date).filter(row=>row.location.key===s.places[0].lat.toFixed(3)+','+s.places[0].lng.toFixed(3)+':'+zone);
 assert.equal(plan.length,1);assert.equal(plan[0].time,'12:00');assert.deepEqual(findWeatherNotices({owner:'u',trip:s.trip,dates:[date],location:manali,forecast:value,scopes:{[date]:plan},now}),[]);
});

test('forecast-change comparisons use the same scheduled window in the old and new forecasts',()=>{
 const before=forecast(),after=forecast();before.fetchedAt-=3600001;before.hours[1].rain=99;before.hours[1].rainMm=15;before.hours[13].rain=35;before.hours[13].rainMm=.1;after.hours[13].rain=85;after.hours[13].rainMm=9;
 const trip={id:'t',start_date:date,end_date:date,timezone:zone},[notice]=findWeatherNotices({owner:'u',trip,dates:[date],location:manali,previous:before,forecast:after,scopes:{[date]:[scope(manali,'12:00')]},now});assert.equal(notice.worsened,true);assert.match(notice.detail,/35% to 85%/);assert.doesNotMatch(notice.detail,/99%/);
});

test('manually exploring an hour outside scheduled plans is explicitly labelled',()=>{
 const value=forecast(),html=forecastDetailsHtml({location:manali,date,forecast:value,scopes:[scope(manali,'12:00')],selectedAt:value.hours[1].at});assert.match(html,/Selected hour; may be outside your plans/);assert.doesNotMatch(html,/Only known scheduled hours are included/);
});

test('combined day range shows the actual departure/arrival temperatures, without any 1am minima',()=>{
 const s=sample(),read=location=>{const result=forecast(location.lat>30?0:7);if(location.lat<30)result.hours=result.hours.map(hour=>({...hour,temp:hour.time==='01:00'?7:16}));return result;};
 const groups=weatherPlanGroups(weatherDayPlan(s,date),read),value=weatherDaySummary(groups);assert.equal(value.row.min,16);assert.equal(value.row.max,20);assert.equal(value.fullDay,false);
 const html=dayForecastHtml({groups,date,trip:s.trip,read});assert.match(html,/<strong>16–20°<\/strong>/);assert.doesNotMatch(html,/View areas|2 areas|Times in|stay booking\.|journey between/);assert.doesNotMatch(html,/data-weather-area-index|Forecasts for your stops|Manali|Delhi/);assert.match(html,/<dt>Highest hourly precipitation chance<\/dt>/);assert.match(html,/Rainfall/);
});
test('untimed cities and stays cannot import overnight minima into a scheduled combined range',()=>{
 const groups=weatherPlanGroups([scope(manali,'12:00'),scope(delhi),scope(amritsar,'',0,{kind:'stay',start:'00:00',end:'06:00'})],()=>forecast(-10));
 const value=weatherDaySummary(groups);assert.equal(value.row.min,20);assert.equal(value.row.max,20);assert.equal(value.partial,true);assert.equal(value.included.length,1);
 const full=weatherDaySummary(weatherPlanGroups([scope(manali),scope(delhi)],()=>forecast(-10)));assert.equal(full.row.min,-10);assert.equal(full.fullDay,true);
});
test('info overlay uses a unique native target and a single escaped explanation',()=>{
 const a=weatherInfoHtml('Scheduled hours <only>.'),b=weatherInfoHtml('Other forecast.');const target=a.match(/popovertarget="([^"]+)/)[1];assert.match(a,new RegExp('id="'+target+'"'));assert.match(a,/popover role="note"/);assert.match(a,/Scheduled hours &lt;only&gt;\./);assert.ok(!b.includes(target));
});
test('missing coverage stays concise and never exposes the removed explanatory paragraphs',()=>{
 const html=forecastDetailsHtml({location:{...manali,areaId:'x'},date,forecast:forecast(),scopes:[scope(manali,'21:00',0,{kind:'stay',start:'21:00',end:'24:00'})],partial:true});
 assert.match(html,/Partial forecast/);assert.match(html,/popover role="note"[^>]*>Partial forecast for matched stops/);assert.match(html,/GeoNames<\/a>/);assert.doesNotMatch(html,/Times in|hour ending at each shown time|Area names by|Model forecast;|stay booking|weather-schedule-context/);
});

test('a day combines precipitation metrics across its actual timed areas instead of copying the rain-code area',()=>{
 const s=sample(),read=location=>{
  const value=forecast();
  if(location.lat>30){value.hours[12].code=61;Object.assign(value.hours[13],{rain:3,rainMm:.1});}
  else{value.hours[19].code=0;Object.assign(value.hours[20],{rain:9,rainMm:1.1});}
  return value;
 };
 const groups=weatherPlanGroups(weatherDayPlan(s,date),read),value=weatherDaySummary(groups);
 assert.equal(value.row.rain,9);assert.ok(Math.abs(value.row.rainMm-1.2)<.00001);
 const html=dayForecastHtml({groups,date,trip:s.trip,read});assert.match(html,/<p>Rain possible<\/p>/);assert.match(html,/<dt>Highest hourly precipitation chance<\/dt><dd>9%<\/dd>/);assert.match(html,/<dd>1.2 mm<\/dd>/);
 assert.doesNotMatch(html,/Forecast location|data-weather-area-index|Manali|Delhi/);
});
test('rain outside the selected visit interval cannot determine the day condition',()=>{
 const value=forecast();Object.assign(value.hours[12],{code:61,rain:90,rainMm:10});Object.assign(value.hours[13],{code:0,rain:3,rainMm:0});
 const groups=weatherPlanGroups([scope(manali,'12:00')],()=>value),html=dayForecastHtml({groups,date,trip:sample().trip,read:()=>value});
 assert.match(html,/Mostly dry/);assert.match(html,/<dd>0 mm<\/dd>/);assert.match(html,/<dd>3%<\/dd>/);assert.doesNotMatch(html,/Rain possible|<p>Rain<\/p>/);
});

test('overlapping visits cannot count the same rain hour twice across nearby forecast cells',()=>{
 const read=location=>{const value=forecast();Object.assign(value.hours[13],{rain:60,rainMm:location.key===manali.key?.8:1.2});return value;};
 const groups=weatherPlanGroups([scope(manali,'12:00',45),scope(delhi,'12:15',30)],read),value=weatherDaySummary(groups);
 assert.equal(value.row.periodHours.length,1);assert.equal(value.row.rainMm,1.2);assert.equal(value.row.rain,60);
});
