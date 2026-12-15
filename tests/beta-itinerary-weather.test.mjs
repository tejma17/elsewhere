import test from 'node:test';
import assert from 'node:assert/strict';
import {createWeatherClient,weatherLocation,weatherClock,forecastWindow,normaliseForecast,dailyForecast,visitForecast,weatherRisk,weatherCondition,forecastCondition,weatherCacheTtl,WEATHER_TTL,WEATHER_PLANNING_TTL} from '../beta/weather-data.js';
import {forecastDetailsHtml,handleWeatherAction,placeDetailIntro,mountPlaceDetailWeather,placeForecastHtml,airQualityDetailsHtml} from '../beta/itinerary-weather.js';

const now=Date.parse('2026-11-22T00:00:00Z'),location=weatherLocation({lat:31.62,lng:74.88,title:'Sample place'},'Asia/Kolkata');
const raw=(start='2026-11-21T18:30:00Z',count=48)=>({hourly:{time:Array.from({length:count},(_,i)=>Date.parse(start)/1000+i*3600),temperature_2m:Array.from({length:count},(_,i)=>10+i%24),apparent_temperature:Array(count).fill(9),precipitation_probability:Array(count).fill(70),precipitation:Array(count).fill(.2),rain:Array(count).fill(.2),showers:Array(count).fill(0),weather_code:Array(count).fill(2),snowfall:Array(count).fill(0),wind_gusts_10m:Array(count).fill(12),is_day:Array(count).fill(1)}});
const storage=()=>{const data=new Map();return {get length(){return data.size;},key:i=>[...data.keys()][i],getItem:key=>data.get(key),setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};};

test('visit timezone selects the correct hour and supplies the full-day range for untimed visits',()=>{
 const forecast=normaliseForecast(raw(),location.zone,now),noon=visitForecast(forecast,'2026-11-22','12:00');
 assert.equal(noon.temp,22);assert.equal(noon.time,'12:00');assert.equal(noon.average,false);
 assert.equal(visitForecast(forecast,'2026-11-22','14:00').temp,24);
 assert.equal(visitForecast(forecast,'2026-11-22','12:45').time,'12:00');
 const daily=visitForecast(forecast,'2026-11-22','');assert.equal(daily.average,true);assert.equal(daily.temp,21.5);assert.equal(daily.min,10);assert.equal(daily.max,33);
 assert.equal(visitForecast(forecast,'2026-12-20','12:00'),null);
});
test('visit precipitation describes the hour after its displayed start, including midnight',()=>{
 const response=raw();
 response.hourly.precipitation_probability[12]=91;
 response.hourly.precipitation_probability[13]=9;
 response.hourly.rain[13]=.5;
 response.hourly.precipitation_probability[24]=18;
 const forecast=normaliseForecast(response,location.zone,now);
 const visit=visitForecast(forecast,'2026-11-22','12:45');
 assert.equal(visit.time,'12:00');assert.equal(visit.rain,9);assert.equal(visit.rainMm,.5);
 assert.equal(visitForecast(forecast,'2026-11-22','23:45').rain,18);
 const last=visitForecast(forecast,'2026-11-23','23:00');
 assert.equal(last.rain,null);assert.equal(last.rainMm,null);
});
test('DST uses actual Unix timestamps and local day boundaries, including repeated hours',()=>{
 const forecast=normaliseForecast(raw('2026-11-01T04:00:00Z',30),'America/New_York',now),day=dailyForecast(forecast,'2026-11-01');
 assert.equal(day.hours.length,25);assert.equal(day.hours.filter(x=>x.time==='01:00').length,2);
 assert.equal(weatherClock(Date.parse('2026-11-01T17:00:00Z')/1000,'America/New_York').time,'12:00');
});
test('a future visit uses that date rather than today and labels its range with the visit date',()=>{
 const response=raw();
 response.hourly.temperature_2m=response.hourly.temperature_2m.map((value,i)=>value+(i>=24?30:0));
 const forecast=normaliseForecast(response,location.zone,now);
 assert.equal(visitForecast(forecast,'2026-11-22','12:00').temp,22);
 assert.equal(visitForecast(forecast,'2026-11-23','12:00').temp,52);
 const html=forecastDetailsHtml({location,date:'2026-11-23',time:'12:00',forecast});
 assert.match(html,/<strong>52°<\/strong><small>Mon, Nov 23/);assert.doesNotMatch(html,/40–63°|\btoday\b/);
});
test('rain risk requires disruptive amounts, with more serious travel conditions taking priority',()=>{
 for(const rain of [0,60,70,90])assert.equal(weatherRisk({rain,code:61,gusts:12,snow:0}),null);
 assert.equal(weatherRisk({rain:71,code:61,rainMm:8}).kind,'rain');
 assert.equal(weatherRisk({rain:80,code:61,rainMm:.1},true),null);
 assert.equal(weatherRisk({rain:80,code:95,gusts:60,snow:1}).kind,'storm');
 assert.equal(weatherRisk({code:66}).kind,'ice');assert.equal(weatherRisk({code:71,snow:0}).kind,'snow');
 assert.equal(weatherRisk({code:0,gusts:45}).kind,'wind');
 assert.equal(weatherRisk({code:0,temp:40,feels:41}).kind,'heat');
 assert.equal(weatherRisk({code:0,temp:30,max:41,hours:[{feels:43}]}).kind,'heat');
 assert.equal(weatherCondition(61).icon,'rain','condition icon is independent of risk threshold');
 assert.equal(weatherCondition(0,0,0).icon,'moon');assert.equal(weatherCondition(0,46).icon,'wind');
});
test('missing fields stay unavailable rather than inventing zero weather, and invalid pins never query',()=>{
 const response=raw();response.hourly.temperature_2m[0]=null;response.hourly.apparent_temperature[1]=null;response.hourly.precipitation_probability[2]=null;
 const forecast=normaliseForecast(response,location.zone,now),row=visitForecast(forecast,'2026-11-22','01:00');
 assert.equal(row.feels,null);assert.equal(row.rain,null);assert.equal(dailyForecast(forecast,'2026-11-22').hours.length,23);
 response.hourly.precipitation_probability.fill(null);response.hourly.wind_gusts_10m.fill(null);response.hourly.snowfall.fill(null);
 const missing=dailyForecast(normaliseForecast(response,location.zone,now),'2026-11-22');assert.equal(missing.rain,null);assert.equal(missing.gusts,null);assert.equal(missing.snow,null);
 for(const place of [{lat:null,lng:null},{lat:'',lng:''},{lat:91,lng:0},{lat:0,lng:181}])assert.equal(weatherLocation(place,'UTC'),null);
 assert.ok(weatherLocation({lat:0,lng:0},'UTC'));
 assert.throws(()=>normaliseForecast({hourly:{time:[]}},'UTC'),/Invalid/);
});
test('forecast horizon handles local dates and does not present climate averages as future forecasts',()=>{
 assert.equal(forecastWindow('2026-11-21',location.zone,now),'past');
 assert.equal(forecastWindow('2026-12-07',location.zone,now),'available');
 assert.equal(forecastWindow('2026-12-08',location.zone,now),'future');
 assert.equal(forecastWindow('unscheduled',location.zone,now),'unscheduled');
});
test('same-location requests deduplicate, nearby locations batch and cache survives a new client',async()=>{
 let calls=0,lastUrl;const saved=storage(),fetcher=async url=>{calls++;lastUrl=new URL(url);const n=lastUrl.searchParams.get('latitude').split(',').length;return {ok:true,json:async()=>n===1?raw():Array.from({length:n},()=>raw())};};
 const client=createWeatherClient({fetcher,storage:saved,now:()=>now});
 const duplicate=client.load(location);assert.equal(client.load(location),duplicate);
 const other=weatherLocation({lat:31.625,lng:74.89,title:'Other stop'},location.zone);
 await Promise.all([duplicate,client.load(other)]);assert.equal(calls,1);
 assert.equal(lastUrl.origin,'https://api.open-meteo.com');assert.equal(lastUrl.searchParams.get('timezone'),location.zone);assert.equal(lastUrl.searchParams.get('timeformat'),'unixtime');
 assert.equal(lastUrl.searchParams.get('precipitation_unit'),'mm');assert.match(lastUrl.searchParams.get('hourly'),/precipitation,rain,showers/);
 assert.equal(lastUrl.searchParams.has('name'),false);assert.equal(lastUrl.searchParams.has('trip'),false);
 await client.load(location);assert.equal(calls,1);
 const reopened=createWeatherClient({fetcher,storage:saved,now:()=>now+1000});await reopened.load(location);assert.equal(calls,1);
 assert.equal(visitForecast(reopened.read(location),'2026-11-22','18:00').temp,28,'time edits reuse the same cached forecast');
});
const mountain=weatherLocation({lat:-22.95,lng:-68.2,title:'Mountain stop'},location.zone);
const plain=weatherLocation({lat:-30,lng:-60,title:'Flat stop'},location.zone);

function modelFixture({stations=false,alternate='complete'}={}){
 const requests=[];
 const json=body=>({ok:true,json:async()=>body});
 const text=body=>({ok:true,text:async()=>body});
 const fetcher=async url=>{
  const {hostname,pathname,searchParams:params}=new URL(url);
  requests.push({hostname,pathname,params});
  const lats=(params.get('latitude')??'').split(',').map(Number);
  const lngs=(params.get('longitude')??'').split(',').map(Number);
  if(pathname==='/v1/elevation')return json({elevation:lats.map((lat,i)=>lat<-25?200:[2000,1500,2400,1800,1900][i%5])});
  if(pathname==='/sites/networks.php')return text('stid,station_name,lat,lon,elev,begints,endts,iem_network\n'+
   'WRNG,Near but much lower,-22.95,-68.2,1000,2024-01-01,,XX__ASOS\n'+
   (stations?'TEST,Same elevation,-22.96,-68.21,2010,2024-01-01,,XX__ASOS\n':''));
  if(pathname==='/cgi-bin/request/asos.py'){
   const start=Date.parse('2026-11-08T00:00:00Z');
   const lines=Array.from({length:240},(_,i)=>`TEST,${new Date(start+i*3600000).toISOString().slice(0,16).replace('T',' ')},50`);
   return text(['station,valid,tmpf',...lines].join('\n'));
  }
  if(hostname==='previous-runs-api.open-meteo.com'){
   const start=Date.parse('2026-11-08T00:00:00Z')/1000;
   const time=Array.from({length:336},(_,i)=>start+i*3600);
   const series=Object.fromEntries([1,3].flatMap(lead=>Object.entries({best_match:14,gfs_seamless:10,icon_seamless:12})
    .map(([model,temp])=>[`temperature_2m_previous_day${lead}_${model}`,time.map(()=>temp)])));
   return json({hourly:{time,...series}});
  }
  const model=params.get('models');
  if(params.has('forecast_hours')){
   const elevation={best_match:1400,gfs_seamless:1700,icon_seamless:1980}[model];
   const rows=lats.map((lat,i)=>({latitude:lat,longitude:lngs[i],elevation}));
   return json(rows.length===1?rows[0]:rows);
  }
  if(model){
   if(alternate==='failed')return {ok:false};
   const {time,temperature_2m,apparent_temperature}=raw().hourly;
   const selected=temperature_2m.map(temp=>temp+5);
   if(alternate==='partial')selected[25]=null;
   return json({hourly:{time,temperature_2m:selected,apparent_temperature:apparent_temperature.map(temp=>temp+2)}});
  }
  const rows=lats.map((lat,i)=>({...raw(),latitude:lat+.02,longitude:lngs[i],elevation:lat<-25?200:2000}));
  return json(rows.length===1?rows[0]:rows);
 };
 return {requests,fetcher};
}

test('terrain fit selects an alternate for rugged locations and leaves comparable flat locations on best match',async()=>{
 const {requests,fetcher}=modelFixture();
 const client=createWeatherClient({storage:storage(),now:()=>now,fetcher});
 const [ridge,lowland]=await Promise.all([client.load(mountain),client.load(plain)]);
 assert.equal(ridge.temperatureSelection.evidence,'terrain');
 assert.equal(ridge.temperatureSelection.model,'icon_seamless');
 assert.equal(lowland.temperatureSelection.model,'best_match');
 assert.equal(lowland.hours[0].temp,10);
 assert.equal(requests.filter(({pathname,params})=>pathname==='/v1/forecast'&&!params.has('models')).length,1);
 assert.equal(requests.find(({params})=>params.get('forecast_days')==='7').params.get('cell_selection'),'nearest');
 const visit=visitForecast(ridge,'2026-11-22','12:00');
 assert.deepEqual([visit.temp,visit.feels,visit.rain,visit.rainMm,visit.code],[27,11,70,.2,2]);
 assert.equal(dailyForecast(ridge,'2026-11-22').min,15);
});

test('station errors take priority when the station is nearby at a comparable elevation',async()=>{
 const {requests,fetcher}=modelFixture({stations:true});
 const client=createWeatherClient({storage:storage(),now:()=>now,fetcher});
 const forecast=await client.load(mountain);
 assert.equal(forecast.temperatureSelection.evidence,'stations');
 assert.equal(forecast.temperatureSelection.model,'gfs_seamless');
 assert.equal(forecast.hours[0].temp,15);
 assert.equal(requests.find(({pathname})=>pathname.includes('asos.py')).params.get('station'),'TEST');
 assert.equal(requests.find(({hostname})=>hostname.startsWith('previous-runs')).params.get('elevation'),'2010');
 assert.equal(requests.some(({params})=>params.has('forecast_hours')),false);
 const html=forecastDetailsHtml({location:mountain,date:'2026-11-22',time:'12:00',forecast});
 assert.match(html,/Copernicus DEM.*Iowa Environmental Mesonet/);
});

test('missing alternate data keeps whole default days and an unavailable alternate keeps the base forecast',async()=>{
 for(const [alternate,expected] of [['partial',15],['failed',10]]){
  const {fetcher}=modelFixture({alternate});
  const forecast=await createWeatherClient({storage:storage(),now:()=>now,fetcher}).load(mountain);
  assert.equal(dailyForecast(forecast,'2026-11-22').min,expected);
  assert.equal(dailyForecast(forecast,'2026-11-23').min,10);
 }
});

test('older forecasts refresh after the model policy change and remain available offline',async()=>{
 const saved=storage(),legacy=normaliseForecast(raw(),mountain.zone,now);
 legacy.metricsVersion=2;
 saved.setItem(`elsewhere:forecast:v1:${mountain.key}:2026-11-22`,JSON.stringify(legacy));
 const offline=createWeatherClient({storage:saved,now:()=>now,online:()=>false});
 assert.equal((await offline.load(mountain)).stale,true);
 const {fetcher}=modelFixture();
 const client=createWeatherClient({storage:saved,now:()=>now,fetcher});
 assert.equal((await client.load(mountain)).hours[0].temp,15);
 assert.equal(client.read(mountain).stale,false);
});

test('rain and showers combine as liquid rain; snow water equivalent is not mislabelled rain',()=>{
 const data=raw();data.hourly.rain[0]=2;data.hourly.showers[0]=3;data.hourly.precipitation[0]=7;data.hourly.snowfall[0]=1;
 let value=normaliseForecast(data,location.zone,now);assert.equal(value.hours[0].rainMm,5);assert.equal(value.hours[0].precipMm,7);
 data.hourly.rain[0]=null;value=normaliseForecast(data,location.zone,now);assert.equal(value.hours[0].rainMm,null);
 data.hourly.snowfall[0]=0;value=normaliseForecast(data,location.zone,now);assert.equal(value.hours[0].rainMm,7);
});
test('installed caches upgrade once for rain measurements without changing keys or re-fetching on time edits',async()=>{
 const saved=storage(),legacy=normaliseForecast(raw(),location.zone,now);delete legacy.metricsVersion;for(const hour of legacy.hours)delete hour.rainMm;
 saved.setItem('elsewhere:forecast:v1:'+location.key+':2026-11-22',JSON.stringify(legacy));let calls=0;
 const client=createWeatherClient({storage:saved,now:()=>now,fetcher:async()=>{calls++;return {ok:true,json:async()=>raw()};}});
 assert.equal(client.read(location).stale,true);assert.equal(client.read(location).hours[0].rainMm,undefined);
 await client.load(location);assert.equal(calls,1);assert.equal(client.read(location).stale,false);
 await client.load(location);assert.equal(calls,1);assert.equal(visitForecast(client.read(location),'2026-11-22','14:45').rainMm,.2);
});
test('stale data remains usable offline and network failures back off without retry loops',async()=>{
 let time=now,calls=0;const options={trip:{start_date:'2026-11-22',end_date:'2026-11-23',timezone:location.zone}},saved=storage(),client=createWeatherClient({storage:saved,now:()=>time,fetcher:async()=>{calls++;return {ok:true,json:async()=>raw()};}});
 await client.load(location,options);time+=WEATHER_TTL+1;assert.equal(client.read(location,options).stale,true);
 const offline=createWeatherClient({storage:saved,now:()=>time,online:()=>false,fetcher:()=>{throw Error('must not fetch');}});
 assert.equal((await offline.load(location,options)).stale,true);
 const failed=createWeatherClient({storage:storage(),now:()=>time,fetcher:async()=>{calls++;return {ok:false};}});
 await assert.rejects(failed.load(location));await assert.rejects(failed.load(location));assert.equal(calls,2);
 time+=5*60000+1;await assert.rejects(failed.load(location));assert.equal(calls,3);
});
test('hourly freshness applies only within the trip dates in its timezone',()=>{
 const trip={start_date:'2026-11-22',end_date:'2026-11-22',timezone:location.zone};
 assert.equal(weatherCacheTtl(trip,Date.parse('2026-11-21T18:29:59Z')),WEATHER_PLANNING_TTL);
 assert.equal(weatherCacheTtl(trip,Date.parse('2026-11-21T18:30:00Z')),WEATHER_TTL);
 assert.equal(weatherCacheTtl(trip,Date.parse('2026-11-22T18:29:59Z')),WEATHER_TTL);
 assert.equal(weatherCacheTtl(trip,Date.parse('2026-11-22T18:30:00Z')),WEATHER_PLANNING_TTL);
 assert.equal(weatherCacheTtl({...trip,archived:true},now),WEATHER_PLANNING_TTL);
 assert.equal(weatherCacheTtl(undefined,now),WEATHER_PLANNING_TTL);
 assert.equal(weatherCacheTtl({timezone:location.zone},now),WEATHER_PLANNING_TTL);
});
test('planning keeps a full 24-hour cache across midnight and browser reloads',async()=>{
 let time=now,calls=0;const saved=storage(),trip={start_date:'2026-11-28',end_date:'2026-12-01',timezone:location.zone},options={trip,date:'2026-11-23'};
 const make=()=>createWeatherClient({storage:saved,now:()=>time,fetcher:async()=>{calls++;return {ok:true,json:async()=>raw()};}});
 await make().load(location,options);assert.equal(calls,1);
 time=now+WEATHER_PLANNING_TTL-1;
 const reopened=make();assert.equal(reopened.read(location,options).stale,false);
 await reopened.load(location,options);assert.equal(calls,1);
 assert.equal(visitForecast(reopened.read(location,options),'2026-11-23','17:30').time,'17:00');
 time++;assert.equal(reopened.read(location,options).stale,true);
 await reopened.load(location,options);assert.equal(calls,2);
});
test('an active trip refresh does not shorten another trip cache or fetch its other locations',async()=>{
 let time=now,calls=0;const saved=storage(),client=createWeatherClient({storage:saved,now:()=>time,fetcher:async url=>{calls++;const n=new URL(url).searchParams.get('latitude').split(',').length;return {ok:true,json:async()=>n===1?raw():Array.from({length:n},()=>raw())};}});
 const other=weatherLocation({lat:28.65,lng:77.23,title:'Other trip'},location.zone),planning={trip:{start_date:'2026-11-28',end_date:'2026-11-30',timezone:location.zone}},active={trip:{start_date:'2026-11-22',end_date:'2026-11-24',timezone:location.zone}};
 await Promise.all([client.load(location,planning),client.load(other,planning)]);assert.equal(calls,1);
 time+=2*WEATHER_TTL;
 assert.equal(client.read(location,planning).stale,false);assert.equal(client.read(location,active).stale,true);
 await client.load(other,planning);assert.equal(calls,1);
 await client.load(location,active);assert.equal(calls,2);
 assert.equal(client.read(location,active).stale,false);assert.equal(client.read(other,planning).stale,false);
 time+=WEATHER_TTL-1;await client.load(location,active);assert.equal(calls,2);
 time++;await client.load(location,active);assert.equal(calls,3);
});
test('starting a trip at local midnight immediately applies the hourly policy to an existing cache',async()=>{
 let time=Date.parse('2026-11-21T16:30:00Z'),calls=0;const client=createWeatherClient({storage:storage(),now:()=>time,fetcher:async()=>{calls++;return {ok:true,json:async()=>raw()};}}),options={trip:{start_date:'2026-11-22',end_date:'2026-11-24',timezone:location.zone}};
 await client.load(location,options);time+=90*60000;await client.load(location,options);assert.equal(calls,1);
 time+=30*60000;assert.equal(client.read(location,options).stale,true);
 await client.load(location,options);assert.equal(calls,2);
});
test('newly available forecast dates refresh an otherwise fresh cache',async()=>{
 let calls=0;const client=createWeatherClient({storage:storage(),now:()=>now,fetcher:async()=>{calls++;return {ok:true,json:async()=>calls===1?raw():raw('2026-11-22T18:30:00Z',48)};}});
 await client.load(location,{date:'2026-11-22'});
 await client.load(location,{date:'2026-11-24'});assert.equal(calls,2);
 assert.ok(visitForecast(client.read(location),'2026-11-24','10:00'));
});
test('details show the visit hour or full-day range with actionable weather and its source',()=>{
 const forecast=normaliseForecast(raw(),location.zone,now),html=forecastDetailsHtml({location:{...location,zone:'<unsafe>'},date:'2026-11-22',time:'14:00',forecast});
 assert.match(html,/14:00<\/span>/);assert.match(html,/Light rain possible/);assert.match(html,/<strong>24°<\/strong><small>Sun, Nov 22/);assert.match(html,/<dt>Precipitation chance<\/dt><dd>70%/);assert.match(html,/Open-Meteo/);assert.doesNotMatch(html,/10–33°|Feels like|Wind gusts|polyline|<unsafe>/);
 const day=forecastDetailsHtml({location,date:'2026-11-22',time:'',forecast:{...forecast,stale:true}});
 assert.match(day,/Full-day forecast/);assert.match(day,/<strong>10–33°<\/strong>/);assert.match(day,/Highest hourly precipitation chance/);assert.match(day,/Cached forecast/);
 assert.doesNotMatch(day,/Daily average|Feels like/);assert.match(forecastDetailsHtml({location,date:'2027-01-01',forecast}),/not available yet/);
});
test('weather handler leaves all existing trip actions alone',async()=>{
 assert.equal(await handleWeatherAction({action:'edit-entry',source:null,dialogs:{present:()=>assert.fail()}}),false);
});
test('place details retain all tags and visits, escape content and keep hourly weather collapsed',()=>{
 const place={id:'place',tags:['one','two','three','<four>']},snapshot={entries:[{place_id:'place',date:'2026-11-23',time:'12:00',duration:45},{place_id:'place',date:'2026-11-24',time:'09:30'},{place_id:'place',date:'2026-11-25',time:'11:00',deleted:true}]};
 const intro=placeDetailIntro(snapshot,place);assert.match(intro,/&lt;four&gt;/);assert.match(intro,/12:00/);assert.match(intro,/09:30/);assert.match(intro,/45 min/);assert.doesNotMatch(intro,/11:00|<four>/);
 const forecast=normaliseForecast(raw(),location.zone,now),html=forecastDetailsHtml({location,date:'2026-11-22',time:'12:00',forecast,compact:true});
 assert.match(html,/<details class="place-weather-hours"><summary>Hourly forecast/);assert.doesNotMatch(html,/<details[^>]* open|Feels like|Wind gusts/);assert.match(html,/<dt>Precipitation chance<\/dt>/);
});
test('place sheets outside the forecast horizon leave their weather slot hidden and perform no lookup',()=>{
 const slot={hidden:true},form={querySelector:()=>slot};
 mountPlaceDetailWeather(form,{trip:{timezone:location.zone},entries:[]},{id:'place'},null);assert.equal(slot.hidden,true);assert.equal(slot.innerHTML,undefined);
});

test('place weather starts as one collapsed condition/temperature row with all details inside',()=>{
 const forecast=normaliseForecast(raw(),location.zone,now),html=placeForecastHtml({location,date:'2026-11-22',time:'12:00',forecast});
 assert.match(html,/^<details class="place-weather-disclosure"><summary/);assert.doesNotMatch(html,/^<details[^>]* open/);
 const summary=html.slice(0,html.indexOf('</summary>'));
 assert.match(summary,/22°/);assert.match(summary,/Light rain possible/);assert.doesNotMatch(summary,/Feels like|Air quality|Wind gusts|weather-hourly/);
 assert.match(html.slice(summary.length),/<dt>Precipitation chance<\/dt>/);assert.match(html,/Air quality · US AQI/);assert.match(html,/weather-hourly/);
 const fullDay=placeForecastHtml({location,date:'2026-11-22',forecast,expanded:true});assert.match(fullDay,/^<details[^>]* open>/);assert.match(fullDay,/<strong>Full-day forecast<\/strong>.*?<b>10–33°<\/b>/);
});

test('the place card shows the graph and seven visit hours outside the optional details',()=>{
 const forecast=normaliseForecast(raw(),location.zone,now),date='2026-11-22';
 const html=placeForecastHtml({location,date,time:'23:30',forecast});
 const visible=html.slice(html.indexOf('</details>')+'</details>'.length);
 assert.match(visible,/Hourly temperature and precipitation chance/);
 assert.deepEqual([...visible.matchAll(/data-weather-hour="(\d+)"/g)].map(match=>Number(match[1])),forecast.hours.slice(20,27).map(hour=>hour.at));
 assert.match(visible,/data-weather-planned aria-pressed="true" aria-label="23:00/);
 assert.match(visible,/Mon.*02:00/);
 const untimed=placeForecastHtml({location,date,forecast});
 assert.match(untimed,/Set a visit time to see nearby hours/);
 assert.doesNotMatch(untimed,/data-weather-hour=/);
});
test('AQI identifies its scale, category, peaks and source without inventing unavailable values',()=>{
 const html=airQualityDetailsHtml({reading:{aqi:125,pm25:44,pm10:null,count:3,partial:true},peak:true});
 assert.match(html,/US AQI/);assert.match(html,/125/);assert.match(html,/Unhealthy for sensitive groups/);assert.match(html,/Peak PM2.5/);assert.match(html,/Partial forecast/);assert.match(html,/CAMS via Open-Meteo/);
 assert.match(html,/<dd>— <span>μg/);assert.match(airQualityDetailsHtml({available:false}),/Available nearer your visit/);
 assert.match(airQualityDetailsHtml({loading:true}),/Loading air quality/);
 assert.doesNotMatch(airQualityDetailsHtml(),/Good|<strong>0/);
});

test('low probability rain has a distinct icon and visible hourly label while metrics stay intact',()=>{
 const trace={code:61,rain:3,rainMm:.1,isDay:1},wet={code:0,rain:9,rainMm:.5,isDay:1};
 assert.deepEqual(forecastCondition(trace),{icon:'cloud',label:'Mostly dry'});
 assert.deepEqual(forecastCondition(wet),{icon:'rain-possible',label:'Rain possible'});
 assert.equal(forecastCondition({...wet,rain:40}).icon,'rain');
 assert.equal(forecastCondition({...wet,rainMm:0}).icon,'sun');
 assert.equal(forecastCondition({...trace,rain:70}).icon,'rain');
 assert.equal(forecastCondition({...wet,rainMm:null,code:61}).icon,'rain-possible');
 assert.equal(forecastCondition({...wet,rainMm:null,rain:null,code:61}).icon,'rain','without amount or probability the provider condition applies');
 assert.equal(forecastCondition({...trace,code:95,rainMm:0}).icon,'storm');
 assert.equal(forecastCondition({...trace,code:66,rainMm:0}).icon,'ice');
 assert.equal(forecastCondition({...trace,code:71,rainMm:0}).icon,'snow');
 const value=normaliseForecast(raw(),location.zone,now);value.hours[14].code=trace.code;Object.assign(value.hours[15],trace);Object.assign(value.hours[16],wet);Object.assign(value.hours[17],{...wet,rain:40});
 const html=forecastDetailsHtml({location,date:'2026-11-22',time:'14:00',forecast:value});
 assert.match(html,/Mostly dry/);assert.match(html,/<dd>3%<\/dd>/);assert.match(html,/<dd>0.1 mm<\/dd>/);
 const hourlyButton=hour=>html.match(new RegExp(`<button type="button" data-weather-hour="${hour.at}"[^>]*>(.*?)</button>`))[1];
 const possible=hourlyButton(value.hours[15]),rain=hourlyButton(value.hours[16]),icon=markup=>markup.match(/<svg[^>]*>.*?<\/svg>/)[0];
 assert.match(possible,/<small>9%<\/small><span class="weather-possible-label">Rain possible<\/span>/);
 assert.doesNotMatch(rain,/weather-possible-label/);
 assert.notEqual(icon(possible),icon(rain));
});
